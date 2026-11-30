#!/usr/bin/env node
"use strict";

require("dotenv").config({ quiet: true });

const backup = require("../backup/service");

backup
  .createBackupRun()
  .then((r) => {
    console.log(JSON.stringify(r, null, 2));
    process.exit(r.status === "failed" ? 1 : 0);
  })
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });