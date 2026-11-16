# BHOOMI update – how to apply

1. Back up your database and code:  pg_dump bhoomi > backup_before_migrate.sql   (do NOT commit it)
2. Unzip this over your project folder (same folder layout, files are replaced/added).
3. Delete these old files if you have them (dropped / replaced):
   - db/migrations/002_split_farmers_farms.sql
   - src/tests/vitest-compat.ts
4. npm install
5. npm run migrate        (try on a copy of the DB first)
6. npm test
7. npm run dev  -> log in -> dashboard shows the new sections
8. Optional demo data:  SIM_MOBILE=<mobile> SIM_PASSWORD=<password> npm run simulate
9. Dataset: npm run generate:sample && npm run import:dataset -- --file data/sample_irrigation_dataset.csv --mapping data/mappings/synthetic-sample.json
   For a real Kaggle CSV see docs/ml-dataset.md
Notes: Hindi/Kannada text needs a native-speaker check. Test weather with your own API key locally.
