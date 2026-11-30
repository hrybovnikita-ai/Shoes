"use strict";
const router = require('express').Router();
const requireAdmin = require('../middleware/requireAdmin');
const { rateLimit } = require('../lib/rateLimit');
const { wrap } = require('../commerce/common');
const service = require('./service');
router.post('/events/analytics', rateLimit({name:'analytics-events',windowMs:60000,max:90}), wrap(async(req,res)=>{
  const result = await service.recordEvent(req.body);
  res.status(result.recorded ? 201 : 200).json({success:true,...result});
}));
router.get(['/admin/analytics','/admin/analytics/export'], ...requireAdmin,
  rateLimit({name:'analytics-report',windowMs:60000,max:30}), wrap(async(req,res)=>{
    res.setHeader('Cache-Control','private, no-store');
    const data = await service.report(service.range(req.query));
    if (req.path.endsWith('/export')) {
      res.setHeader('Content-Disposition','attachment; filename="shoes-sales-analytics.csv"');
      return res.type('text/csv').send(service.toCsv(data));
    }
    res.json({success:true,...data});
  }));
module.exports = router;
