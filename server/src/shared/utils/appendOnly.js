// Append-only Mongoose collections (audit trails, ledgers): new documents
// can be inserted; existing ones can't be changed or removed through
// Mongoose. Same protection as users/models/RoleAudit.js, as a helper.
//
// Not protected: { middleware: false }, the raw driver
// (Model.collection.*), $out / $merge, and anyone with database
// credentials. Only database privileges would cover those.

export const appendOnlyError = (label) => {
  const error = new Error(`${label} entries are append-only.`);
  // Only reachable through a server-code bug, never through API input.
  error.statusCode = 500;
  return error;
};

export const makeAppendOnly = (schema, label) => {
  const reject = () => {
    throw appendOnlyError(label);
  };

  // Only the first insert of a new document.
  schema.pre("save", function () {
    if (!this.isNew) reject();
  });

  schema.pre(
    ["updateOne", "updateMany", "findOneAndUpdate", "replaceOne", "findOneAndReplace", "deleteOne", "deleteMany", "findOneAndDelete"],
    { document: false, query: true },
    reject
  );

  schema.pre(["updateOne", "deleteOne"], { document: true, query: false }, reject);

  // bulkWrite (and bulkSave): only { insertOne } operations.
  schema.pre("bulkWrite", function (ops) {
    if (
      !Array.isArray(ops) ||
      ops.some((op) => !op || Object.keys(op).length !== 1 || !Object.prototype.hasOwnProperty.call(op, "insertOne"))
    ) {
      reject();
    }
  });

  return schema;
};
