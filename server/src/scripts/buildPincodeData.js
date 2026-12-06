// Builds server/src/data/pincodes.json(.gz), the PIN directory behind
// GET /api/organization/pincode/:pin. Run it again to refresh the data,
// then commit the file.
//
// Source: "All India Pincode Directory till last month", Department of
// Posts, on data.gov.in (Government Open Data License - India). See
// docs/COMPANY_PROFILE.md.
//
//   DATA_GOV_IN_API_KEY=<your key> npm run build:pincodes
//       downloads through the data.gov.in API. Get a free key by signing in
//       at data.gov.in (My Account > API Key). The public sample key only
//       returns 10 records per request, so it can't be used here.
//   npm run build:pincodes -- --csv path/to/download.csv
//       uses a CSV downloaded from the dataset page instead.
//   npm run build:pincodes -- --csv path/to/pincode.csv --source-url <url>
//       a CSV from a republication of the same file (the committed data
//       was built this way, see docs/COMPANY_PROFILE.md); the URL is
//       recorded in the file's source.downloadedFrom.
//   ... --lgd-csv villages.csv --lgd-csv urban.csv
//       optional, repeatable: LGD "Pincode to Village Mapping" / "Pincode
//       to Urban Mapping" downloads (lgdirectory.gov.in), added as extra
//       Locality suggestions. Skipped when not given. With --lgd-csv and
//       neither --csv nor an API key, the places are added to the existing
//       data file instead of rebuilding it.
//
// The output is written as JSON, gzipped when larger than 5 MB.
import "../config/loadEnv.js";
import { existsSync } from "node:fs";
import { readFile, rm, writeFile, mkdir } from "node:fs/promises";
import { gunzipSync, gzipSync } from "node:zlib";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { PINCODE_SOURCE, addLgdPlaces, buildPincodeIndex, parseCsv } from "../modules/organization/utils/pincodeData.js";

const DATA_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../data");
const JSON_PATH = path.join(DATA_DIR, "pincodes.json");
const GZIP_PATH = `${JSON_PATH}.gz`;
const GZIP_ABOVE = 5 * 1024 * 1024;
const PAGE = 5000;

const arg = (name) => {
  const index = process.argv.indexOf(name);
  return index === -1 ? null : process.argv[index + 1];
};

// Every value of a repeatable option.
const args = (name) => process.argv.flatMap((value, index) => (value === name && process.argv[index + 1] ? [process.argv[index + 1]] : []));

const readExisting = async () => {
  if (existsSync(GZIP_PATH)) return JSON.parse(gunzipSync(await readFile(GZIP_PATH)).toString("utf8"));
  if (existsSync(JSON_PATH)) return JSON.parse(await readFile(JSON_PATH, "utf8"));
  throw new Error("No existing data file to add LGD places to; pass --csv or set DATA_GOV_IN_API_KEY.");
};

const fetchPage = async (apiKey, offset, attempt = 1) => {
  const url = new URL(`https://api.data.gov.in/resource/${PINCODE_SOURCE.resourceId}`);
  url.search = new URLSearchParams({ "api-key": apiKey, format: "json", limit: String(PAGE), offset: String(offset) });
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(120000) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return await response.json();
  } catch (error) {
    if (attempt >= 4) throw new Error(`data.gov.in request at offset ${offset} failed: ${error.message}`);
    await new Promise((resolve) => setTimeout(resolve, attempt * 3000));
    return fetchPage(apiKey, offset, attempt + 1);
  }
};

const downloadRows = async (apiKey) => {
  const rows = [];
  let total = Infinity;
  let datasetUpdated = "";
  for (let offset = 0; offset < total; offset += PAGE) {
    const page = await fetchPage(apiKey, offset);
    total = Number(page.total) || 0;
    datasetUpdated = page.updated_date || datasetUpdated;
    const records = page.records || [];
    if (offset === 0 && total > 0 && records.length < Math.min(total, PAGE)) {
      throw new Error(
        `The API returned ${records.length} records per page; this key is limited (the public sample key returns 10). Use your own key.`
      );
    }
    rows.push(...records);
    console.log(`  ${rows.length.toLocaleString("en-IN")} / ${total.toLocaleString("en-IN")} records`);
    if (!records.length) break;
  }
  return { rows, datasetUpdated };
};

const buildBase = async () => {
  const csvPath = arg("--csv");

  if (!csvPath && !process.env.DATA_GOV_IN_API_KEY && args("--lgd-csv").length) {
    console.log("Adding LGD places to the existing data file ...");
    const existing = await readExisting();
    // Rebuilding the places from the files given, not appending to old ones.
    const pins = Object.fromEntries(Object.entries(existing.pins).map(([pin, { places: _old, ...entry }]) => [pin, entry]));
    const { lgd: _lgd, ...source } = existing.source;
    return { ...existing, source, pins };
  }

  let rows;
  let datasetUpdated;

  if (csvPath) {
    console.log(`Reading ${csvPath} ...`);
    rows = parseCsv(await readFile(csvPath, "utf8"));
    datasetUpdated = arg("--updated") || "";
  } else {
    const apiKey = process.env.DATA_GOV_IN_API_KEY;
    if (!apiKey) {
      throw new Error("Set DATA_GOV_IN_API_KEY (your data.gov.in API key), or pass --csv <file>.");
    }
    console.log("Downloading from data.gov.in ...");
    ({ rows, datasetUpdated } = await downloadRows(apiKey));
  }

  const sourceUrl = csvPath ? arg("--source-url") : null;
  const downloadedFrom = sourceUrl
    ? {
        url: sourceUrl,
        note:
          "Republication of the data.gov.in CSV of this dataset (same Department of Posts data, " +
          "Government Open Data License - India). Not published by the Department of Posts itself.",
      }
    : null;

  return buildPincodeIndex(rows, { datasetUpdated, downloadedFrom });
};

const main = async () => {
  let index = await buildBase();
  if (index.source.pins < 15000) {
    throw new Error(`Only ${index.source.pins} PINs found; expected about 19,000. Not writing the file.`);
  }

  for (const lgdPath of args("--lgd-csv")) {
    console.log(`Reading LGD places from ${lgdPath} ...`);
    index = addLgdPlaces(index, parseCsv(await readFile(lgdPath, "utf8")), { file: path.basename(lgdPath) });
    const added = index.source.lgd.at(-1);
    console.log(`  ${added.kind}: ${added.places.toLocaleString("en-IN")} places added, ${added.skipped.toLocaleString("en-IN")} rows skipped (PIN not in the directory, or no name)`);
  }

  const json = JSON.stringify(index);
  await mkdir(DATA_DIR, { recursive: true });
  if (Buffer.byteLength(json) > GZIP_ABOVE) {
    await writeFile(GZIP_PATH, gzipSync(json, { level: 9 }));
    await rm(JSON_PATH, { force: true });
    console.log(`Wrote ${GZIP_PATH}`);
  } else {
    await writeFile(JSON_PATH, json);
    await rm(GZIP_PATH, { force: true });
    console.log(`Wrote ${JSON_PATH}`);
  }
  console.log(
    `${index.source.records.toLocaleString("en-IN")} post offices, ${index.source.pins.toLocaleString("en-IN")} PINs` +
      (index.source.datasetUpdated ? `, dataset updated ${index.source.datasetUpdated}` : "")
  );
};

try {
  await main();
} catch (error) {
  console.error("Building the PIN directory failed:", error.message);
  process.exitCode = 1;
}
