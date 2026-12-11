const assert = require("node:assert/strict");
const { mkdtemp, rm } = require("node:fs/promises");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { Client } = require("@modelcontextprotocol/sdk/client/index.js");
const { StdioClientTransport } = require("@modelcontextprotocol/sdk/client/stdio.js");
const sqlite3 = require("sqlite3");

async function run() {
    const directory = await mkdtemp(join(tmpdir(), "mcp-sqlite-read-"));
    const dbPath = join(directory, "test.sqlite");
    const client = new Client({name: "read-records-regression", version: "1.0.0"});
    try {
        const db = new sqlite3.Database(dbPath);
        try {
            await new Promise((done, fail) => {
                db.exec(`CREATE TABLE records (id INTEGER PRIMARY KEY, group_name TEXT, due_date TEXT);
                    INSERT INTO records VALUES (1,'a','2025-01-01'),(2,'a',NULL),(3,'b',NULL),(4,'a','');`,
                    (err) => err ? fail(err) : done());
            });
        } finally {
            await new Promise((done, fail) => db.close((err) => err ? fail(err) : done()));
        }

        await client.connect(new StdioClientTransport({
            command: process.execPath,
            args: [join(__dirname, "..", "mcp-sqlite-server.js"), dbPath],
        }));
        const cases = [
            [{ due_date: null }, [2, 3]],
            [{ due_date: null, group_name: "a" }, [2]],
            [{ group_name: "a", due_date: null }, [2]],
            [{ due_date: "", group_name: "a" }, [4]],
        ];
        for (const [conditions, expected] of cases) {
            const result = await client.callTool({
                name: "read_records",
                arguments: { table: "records", conditions },
            });
            assert.notEqual(result.isError, true, result.content[0].text);
            const ids = JSON.parse(result.content[0].text)
                .map(({ id }) => id)
                .sort((a, b) => a - b);
            assert.deepEqual(ids, expected, JSON.stringify(conditions));
        }
        console.log(`${cases.length} read_records cases passed`);
    } finally {
        await client.close();
        await rm(directory, {recursive: true, force: true});
    }
}
run().catch((err) => { console.error(err); process.exitCode = 1; });
