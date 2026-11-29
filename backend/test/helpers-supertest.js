"use strict";

const request = require("supertest");

let agent;
function supertest() {
  if (!agent) agent = request(require("../app"));
  return agent;
}

module.exports = { supertest };