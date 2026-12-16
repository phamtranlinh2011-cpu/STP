import { randomBytes } from "node:crypto";
console.log(randomBytes(32).toString("base64"));
console.error("Store this key in a password manager or secret manager. Do not commit it or store it beside the backup file.");
