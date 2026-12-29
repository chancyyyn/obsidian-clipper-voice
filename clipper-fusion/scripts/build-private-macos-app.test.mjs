import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const buildScript = readFileSync(new URL("./build-private-macos-app.sh", import.meta.url), "utf8");

test("macOS app build does not leave a second app bundle in the repository", () => {
	assert.match(buildScript, /ZIP_PATH=.*builds\/obsidian-clipper-private-macos\.zip/);
	assert.doesNotMatch(buildScript, /OUTPUT_DIR=.*builds\/macos-app/);
	assert.doesNotMatch(buildScript, /ditto[^\n]*PRODUCT_PATH[^\n]*OUTPUT_DIR/);
});
