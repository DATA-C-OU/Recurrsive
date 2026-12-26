# `data.destructive-migration`

## SQL

As found, in `migrations/0007_names.sql`:

```sql
alter table customers add column full_name text;
update customers set full_name = first_name || ' ' || last_name;
alter table customers drop column first_name, drop column last_name;
```

As advised:

```sql
-- The code reads full_name from this release on; the two old columns go in a later one
alter table customers add column full_name text;
update customers set full_name = first_name || ' ' || last_name;
```
