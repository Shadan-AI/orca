# Database access for Cogniton World

## Read a database in a Bot chat or automation

In the Cogniton workbench, open your Bot’s Connectors, choose Add connector, then Databases. Select SQLite, PostgreSQL, MySQL or MongoDB. Set the table or collection and list the columns in order, starting with a unique key. Use a database account restricted to the intended rows and fields. Leave TLS on for network connections. SQLite needs an absolute file path on the Client computer. PostgreSQL uses the default search path. MongoDB authenticates against the selected database.

Test reads a page on the Client. Save repeats the check and seals the configuration in the Client’s Orca profile under the Bot’s ID. Neither action sends sample rows back to the form. The paired owner can list summaries and remove a grant from the same tab. Removing it stops later reads. It cannot retract data already present in chat history or model context.

The Client needs Python 3 with sqlite3 or the appropriate driver (pg8000, PyMySQL, PyMongo). Set `ORCA_DATABASE_PYTHON` to the interpreter with those packages if needed. The interpreter runs with `-I`. Drivers must be visible in that environment.

New personal managed chats with world access use `bot_database_read`. Codex and Claude Code can also use it in native owner chats and Bot automations on a connected Client. Existing conversations keep their original tool list. Start a fresh chat or run the automation in a new chat if needed. The tool lists sources with an empty object and accepts a source ID and optional row offset for up to 40 rows. The model receives only the approved fields. Guest chats, workers and shared projects get no database grant. Saving a connection does not import any data into a world model.

## Discover objects in a world model

The owner chooses a managed Bot on a paired Orca node. The node must advertise `world-database/v1` and the supervising Client must support the database command. Only the owner route may request a read. Shared Bots and shared workspaces receive no database capability. The user selects a world and copies its binding template from the database section of Data access.

## Configure the node

Use Python 3.10 or newer. The default executable is `python3` on macOS and Linux and `python.exe` on Windows. To use a virtual environment set `ORCA_DATABASE_PYTHON` to its absolute Python executable before launching the node. The interpreter runs in isolated mode. Install any required driver in that environment. No package is installed at connection time.

Append a profile to the JSON array in `~/.orca/world-databases.json`. Set `ORCA_DATABASE_PROFILES` before launch to select another private file. On Unix the file must belong to the process user and grant no group or other permissions. Use a user-only directory and file mode 600. On Windows restrict the file ACL to the runtime account. Keep the file outside workspaces and outside any Agent file permissions. Use a dedicated account with SELECT access to limited views. Drivers, plugins and JARs must be trusted by the machine owner. Only the administrator of this node should install them.

```json
[
  {
    "scope": "copy the site, user and node binding from Data access",
    "world": "copy the selected world digest",
    "botId": "copy the exact Bot identifier",
    "id": "Factory",
    "driver": "sqlite",
    "file": "/absolute/path/to/factory.db",
    "tables": [{ "name": "equipment", "key": "id", "columns": ["id", "name", "state"] }]
  }
]
```

Use stable unique logical names and a non-null unique scalar key per view. Grant only specific columns. A literal `"*"` opts into metadata discovery and authorizes the entire table, including future columns. Changing the profile invalidates saved access. The UI sees a reference, driver name, display name and table names. Credentials are supplied to the local interpreter via stdin and excluded from the reply and error text. Python failures are intentionally generic. Check the interpreter, private file, view grants and field types locally.

| Driver                     | Node dependency and profile options                                                                                                                |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| sqlite                     | Standard library, absolute `file`, read-only URI and query-only mode                                                                               |
| duckdb                     | `duckdb`, absolute `file`                                                                                                                          |
| sqlalchemy                 | `sqlalchemy`, DBAPI driver and dialect, `url`, optional `connectArgs`. Examples include `postgresql+pg8000`, `mysql+pymysql` and `oracle+oracledb` |
| jdbc                       | JVM, `JayDeBeApi`, `JPype1`, vendor `class`, `url`, `args` and local `jars` array. Driver must accept read-only mode                               |
| odbc                       | Driver manager, vendor driver, `pyodbc` and `dsn` connection string                                                                                |
| mongodb                    | `pymongo`, `url`, `database` and explicit top-level scalar fields                                                                                  |
| redis                      | `redis`, `url`, explicit hash `keys` on each table and scalar fields. Identity denotes the hash key                                                |
| elasticsearch / opensearch | Standard library, HTTPS `url`, optional `headers`, explicit fields, a sortable scalar key and index name                                           |
| neo4j                      | `neo4j`, `url`, `database`, `user`, `password`, label as the table and scalar properties                                                           |
| external                   | Local distribution with an `orca.world_database` entry point named by `provider`. Supply `options` for the driver                                  |

The external entry point is a callable accepting the local options object. It returns an adapter with `columns(table)` returning column names and `read(table, selected, key, offset, limit)` yielding mappings ordered by key. Limit reads to the requested slice. The adapter runs with the host user's privileges. Do not accept untrusted plugins. The remote command cannot specify an executable, install a plugin, provide connection options or send a query.

## Verify

1. Select the same Bot, refresh sources and test a permitted table. Check that a different world and Bot receive no profiles.
2. Choose the identity and display fields. Save and run discovery. Verify the proposal and approve it in the world model.
3. Bind an enabled owner Bot schedule. A completed chat run without an error and created after authorization triggers a read. Editing the task definition invalidates the binding. Model-assisted naming requires the generated task prompt, a new conversation, no forwarding and a strict JSON response. No task output except the bounded naming suggestion and receipt identifiers is projected.
4. Confirm the next scan observes changed rows, respects manual changes and leaves the original database intact. Remove the profile to revoke future node reads. Historical observations remain in the target world.

SQLite, PostgreSQL via pg8000, MySQL via PyMySQL, DuckDB and H2 via JDBC were exercised with temporary databases. Other drivers require verification with their actual engine, version, authentication method and vendor dialect. SQL reads require simple quoted identifiers. Drivers without native limits in this implementation may scan or buffer a larger result set locally. Use bounded views. Each process has a 12 second timeout and a 256 KiB output limit.
