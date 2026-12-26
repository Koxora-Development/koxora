# Local SQL schema exchange

Development for #148. Use [the enrollment fixture](../examples/enrollment.sql) to try a many-to-many relationship. The supported dialect is a small declarative subset for exchange. Studio never connects to a database or executes statements.

## Supported declarations

- UTF-8 input of at most 128 KiB, 24 tables, 19 columns per table and 48 foreign keys in total. Each CREATE TABLE ends with a semicolon. Use ASCII unquoted identifiers or double-quoted names with letters, numbers, underscores, spaces and hyphens, up to 63 characters. Unquoted names fold to lowercase. Quoted case is preserved.
- Types include SMALLINT, INTEGER, INT, BIGINT, TEXT, BOOLEAN, DATE, TIMESTAMP, REAL, BLOB, CHAR(n), VARCHAR(n), DECIMAL(p,s) and NUMERIC(p,s). Use positive lengths up to 65535 and precision up to 38. Scale can be zero.
- NULL or NOT NULL, PRIMARY KEY, UNIQUE and REFERENCES are allowed on a column. Table-level PRIMARY KEY, UNIQUE and FOREIGN KEY constraints support ordered column lists. A primary key implies NOT NULL. A reference must name an exact primary or unique key of the same column types. A target can be declared later.
- Comments and input formatting are discarded. The exporter quotes identifiers, normalizes types and constraints, and emits schema definitions only. Review the order and dialect before using a definition elsewhere. Data rows, queries, expressions, defaults, generated columns, named constraints, schema qualifiers, indexes and other statements are rejected as a unit.

## Edit a relationship

In **File → Import → SQL schema…**, select a local file or paste the definitions. **Preview** lists the tables and counts the relationships. Fix the first reported problem, then preview again. **New project** creates an independent drawing named after the first table. Keep the original file if you need its comments. Cancel the discard prompt to keep unsaved text when replacing it or closing the dialog.

The first header cell names the table. The other headers are the literal interchange fields `SQL`, `PK / UK` and `ID` in every interface language. Edit a cell directly or use **Editor → JSON**. Keep type names uppercase, use `INTEGER` for `INT` and append ` NOT NULL` to make a field required. Each row has an ID such as `C1` unique within that table. Keep it when renaming the field or moving the row. Ordered key parts use `PK.1 PK.2` on their respective rows and `UK1.1 UK1.2` for the first unique constraint. Separate multiple tags on one row with a space.

A foreign key points from the referencing table to the referenced table. Its label maps ordered lists of local IDs, for example `C1,C2 → C1,C2`. Change the endpoints and label together in page JSON to retarget a key. The referenced columns must still form an ordered key. Undo restores the previous valid page. Save the drawing as a regular Koxora project.

Choose **File → Export → Diagram structure… → SQL schema (.sql)** and review the generated text. Hidden tables, additional shapes, dangling or reversed arrows and invalid declarations stop export. Review deliberate deletions before saving. Removing a connector removes that constraint. SQL does not store drawing geometry, formatting, comments or local row IDs. Re-import assigns IDs from the new column order.

## Limits

The scanner stops at 32,768 tokens. The normalized output must also fit the input limits. Each table may contain up to 19 unique constraints. Up to eight foreign keys can connect a pair of different tables. Self-references are unsupported. The grid layout tries alternative routes for obstructed labels. Dense diagrams can still have crossed lines or overlapping labels. Drag the bend handles to adjust them. Only the table and connection conventions above carry schema meaning.
