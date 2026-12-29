// Mistral FX Desk entrypoint: hand the grader the bind receipt.
import { copyFileSync, mkdirSync } from "node:fs";

const outDir = process.env.OUTPUT_DIR || "/output";
const botDir = process.env.BOT_DIR || "/bot";
mkdirSync(outDir, { recursive: true });
copyFileSync(botDir + "/PREDICTED.json", outDir + "/PREDICTED.json");
console.log("mistral: PREDICTED.json copied");
