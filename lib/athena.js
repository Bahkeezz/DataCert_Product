import {
  AthenaClient,
  GetQueryExecutionCommand,
  GetQueryResultsCommand,
  ListDatabasesCommand,
  ListTableMetadataCommand,
  StartQueryExecutionCommand,
} from "@aws-sdk/client-athena";

if (typeof window !== "undefined") {
  throw new Error(
    "lib/athena.js is server-only and must never be imported in browser code."
  );
}

const SAFE_IDENTIFIER_REGEX = /^[a-zA-Z0-9_]+$/;
const SAFE_REGION_REGEX = /^[a-z0-9-]{4,32}$/;
const S3_BUCKET_REGEX = /^s3:\/\/[a-z0-9][a-z0-9.-]{1,61}[a-z0-9](\/.*)?$/i;

export class AthenaConnectorError extends Error {
  constructor(message, statusCode = 400) {
    super(message);
    this.name = "AthenaConnectorError";
    this.statusCode = statusCode;
  }
}

export function validateAthenaIdentifier(value, label = "Identifier") {
  const clean = String(value || "").trim();
  if (!clean) {
    throw new AthenaConnectorError(`${label} name is required.`);
  }
  if (clean.length > 128 || !SAFE_IDENTIFIER_REGEX.test(clean)) {
    throw new AthenaConnectorError(
      `Invalid ${label.toLowerCase()} "${clean}". Only letters, numbers, and underscores are allowed.`
    );
  }
  return clean;
}

export function validateAthenaConfig(config, { requireOutputLocation = false } = {}) {
  const region = String(config?.region || "").trim().toLowerCase();
  const accessKeyId = String(config?.accessKeyId || "").trim();
  const secretAccessKey = String(config?.secretAccessKey || "").trim();
  const outputLocation = String(config?.outputLocation || "").trim();

  if (!region || !SAFE_REGION_REGEX.test(region)) {
    throw new AthenaConnectorError(
      "Enter a valid AWS region (for example: us-east-1, eu-west-1, or af-south-1)."
    );
  }
  if (!accessKeyId || accessKeyId.length < 12) {
    throw new AthenaConnectorError("Enter a valid AWS Access Key ID.");
  }
  if (!secretAccessKey || secretAccessKey.length < 16) {
    throw new AthenaConnectorError("Enter a valid AWS Secret Access Key.");
  }
  if (requireOutputLocation) {
    if (!outputLocation || !S3_BUCKET_REGEX.test(outputLocation)) {
      throw new AthenaConnectorError(
        "Enter a valid S3 query results bucket path (for example: s3://your-athena-results-bucket/datacert/)."
      );
    }
  }

  return { region, accessKeyId, secretAccessKey, outputLocation };
}

function createAthenaClient(validConfig) {
  return new AthenaClient({
    region: validConfig.region,
    credentials: {
      accessKeyId: validConfig.accessKeyId,
      secretAccessKey: validConfig.secretAccessKey,
    },
  });
}

function mapAthenaAwsError(err, fallbackMsg) {
  if (err instanceof AthenaConnectorError) return err;

  const name = String(err?.name || "");
  const message = String(err?.message || "");
  const lower = message.toLowerCase();

  if (
    name === "UnrecognizedClientException" ||
    name === "InvalidSignatureException" ||
    lower.includes("security token included in the request is invalid") ||
    lower.includes("signature does not match")
  ) {
    return new AthenaConnectorError(
      "AWS rejected the Access Key ID or Secret Access Key for this region. Verify your IAM credentials.",
      401
    );
  }

  if (name === "AccessDeniedException" || lower.includes("not authorized")) {
    return new AthenaConnectorError(
      "AWS IAM permissions denied this Athena or S3 operation. Check athena:*, glue:Get*, and s3:* permissions.",
      403
    );
  }

  if (name === "EntityNotFoundException" || lower.includes("entity not found")) {
    return new AthenaConnectorError(
      "The selected Athena database or table was not found in AwsDataCatalog.",
      404
    );
  }

  if (lower.includes("output location") || lower.includes("unable to verify/create output bucket")) {
    return new AthenaConnectorError(
      "Athena could not write to the specified S3 Query Results Bucket. Verify the bucket name and region.",
      400
    );
  }

  return new AthenaConnectorError(fallbackMsg, 502);
}

export async function listAthenaDatabases(config) {
  const validConfig = validateAthenaConfig(config, {
    requireOutputLocation: false,
  });
  const client = createAthenaClient(validConfig);

  try {
    const databases = [];
    let nextToken;
    for (let page = 0; page < 5; page += 1) {
      const resp = await client.send(
        new ListDatabasesCommand({
          CatalogName: "AwsDataCatalog",
          NextToken: nextToken,
        })
      );
      for (const db of resp.DatabaseList || []) {
        if (db?.Name) databases.push(db.Name);
      }
      nextToken = resp.NextToken;
      if (!nextToken) break;
    }

    return Array.from(new Set(databases)).sort((a, b) => a.localeCompare(b));
  } catch (err) {
    throw mapAthenaAwsError(
      err,
      "Could not connect to AWS Athena to list databases. Check your region and network connectivity."
    );
  }
}

export async function listAthenaTables(config, database) {
  const validConfig = validateAthenaConfig(config, {
    requireOutputLocation: false,
  });
  const cleanDb = validateAthenaIdentifier(database, "Database");
  const client = createAthenaClient(validConfig);

  try {
    const tables = [];
    let nextToken;
    for (let page = 0; page < 5; page += 1) {
      const resp = await client.send(
        new ListTableMetadataCommand({
          CatalogName: "AwsDataCatalog",
          DatabaseName: cleanDb,
          NextToken: nextToken,
        })
      );
      for (const tbl of resp.TableMetadataList || []) {
        if (!tbl?.Name) continue;
        tables.push({
          name: tbl.Name,
          tableType: tbl.TableType || "EXTERNAL_TABLE",
          columns: (tbl.Columns || []).map((c) => ({
            name: c.Name || "",
            type: c.Type || "string",
          })),
        });
      }
      nextToken = resp.NextToken;
      if (!nextToken) break;
    }

    return tables.sort((a, b) => a.name.localeCompare(b.name));
  } catch (err) {
    throw mapAthenaAwsError(
      err,
      `Could not list tables in Athena database "${cleanDb}".`
    );
  }
}

export async function fetchAthenaTableRows(
  config,
  database,
  table,
  limit = 5000
) {
  const validConfig = validateAthenaConfig(config, {
    requireOutputLocation: true,
  });
  const cleanDb = validateAthenaIdentifier(database, "Database");
  const cleanTable = validateAthenaIdentifier(table, "Table");
  const safeLimit = Math.max(1, Math.min(5000, Number(limit) || 5000));
  const client = createAthenaClient(validConfig);

  try {
    const startResp = await client.send(
      new StartQueryExecutionCommand({
        QueryString: `SELECT * FROM "${cleanDb}"."${cleanTable}" LIMIT ${safeLimit}`,
        QueryExecutionContext: {
          Catalog: "AwsDataCatalog",
          Database: cleanDb,
        },
        ResultConfiguration: {
          OutputLocation: validConfig.outputLocation,
        },
      })
    );

    const queryExecutionId = startResp.QueryExecutionId;
    if (!queryExecutionId) {
      throw new AthenaConnectorError(
        "Athena did not return a query execution ID.",
        502
      );
    }

    // Poll until query finishes (max ~27 seconds)
    let state = "QUEUED";
    let reason = "";
    for (let attempt = 0; attempt < 45; attempt += 1) {
      const execResp = await client.send(
        new GetQueryExecutionCommand({ QueryExecutionId: queryExecutionId })
      );
      state = execResp?.QueryExecution?.Status?.State || "UNKNOWN";
      reason = execResp?.QueryExecution?.Status?.StateChangeReason || "";

      if (state === "SUCCEEDED") {
        break;
      }
      if (state === "FAILED" || state === "CANCELLED") {
        throw new AthenaConnectorError(
          reason || `Athena query ${state.toLowerCase()}.`,
          400
        );
      }
      await new Promise((r) => setTimeout(r, 600));
    }

    if (state !== "SUCCEEDED") {
      throw new AthenaConnectorError(
        "Athena query timed out waiting for results. Try a smaller row limit or check S3 permissions.",
        504
      );
    }

    let rawHeaders = [];
    const dataRows = [];
    let nextToken;
    let isFirstPage = true;

    for (let page = 0; page < 10; page += 1) {
      const resultsResp = await client.send(
        new GetQueryResultsCommand({
          QueryExecutionId: queryExecutionId,
          NextToken: nextToken,
          MaxResults: 1000,
        })
      );

      const columnInfo = resultsResp?.ResultSet?.ResultSetMetadata?.ColumnInfo || [];
      if (isFirstPage && columnInfo.length > 0) {
        rawHeaders = columnInfo.map((col, idx) =>
          String(col?.Label || col?.Name || `column_${idx + 1}`).trim()
        );
      }

      const resultRows = resultsResp?.ResultSet?.Rows || [];
      let startIdx = 0;
      if (isFirstPage && resultRows.length > 0) {
        // Athena always returns header strings in Rows[0] on the first result page
        if (rawHeaders.length === 0) {
          rawHeaders = (resultRows[0].Data || []).map((cell, idx) =>
            String(cell?.VarCharValue || `column_${idx + 1}`).trim()
          );
        }
        startIdx = 1;
      }

      for (let r = startIdx; r < resultRows.length; r += 1) {
        const rowCells = resultRows[r]?.Data || [];
        const normalized = rawHeaders.map((_, cIdx) =>
          String(rowCells[cIdx]?.VarCharValue ?? "").trim()
        );
        if (normalized.some((cell) => cell !== "")) {
          dataRows.push(normalized);
        }
      }

      isFirstPage = false;
      nextToken = resultsResp.NextToken;
      if (!nextToken || dataRows.length >= safeLimit) break;
    }

    if (rawHeaders.length === 0) {
      throw new AthenaConnectorError(
        `Athena table "${cleanDb}.${cleanTable}" returned zero columns.`
      );
    }

    if (dataRows.length === 0) {
      throw new AthenaConnectorError(
        `Athena table "${cleanDb}.${cleanTable}" has columns (${rawHeaders.length}) but zero rows.`
      );
    }

    return {
      headers: rawHeaders,
      rawHeaders,
      rows: dataRows,
      dataRows,
    };
  } catch (err) {
    throw mapAthenaAwsError(
      err,
      `Could not execute Athena query on "${cleanDb}.${cleanTable}".`
    );
  }
}
