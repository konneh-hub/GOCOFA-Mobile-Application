import { Router } from 'express';

import { requireAuth, requirePermission } from './middleware/auth.js';
import { ValidationError } from './validation.js';
import {
  getReportDefinition,
  parseReportOptions,
  runReport,
  toCsv,
} from './report-service.js';

const router = Router();

router.get('/:reportType', requireAuth, async (request, response, next) => {
  const definition = getReportDefinition(request.params.reportType);
  if (!definition) {
    return response.status(404).json({ error: 'Report type not found.' });
  }

  try {
    await new Promise((resolve, reject) => {
      requirePermission(definition.resource, 'read')(request, response, (error) => {
        if (error) reject(error);
        else resolve();
      });
    });
    if (response.headersSent) return undefined;

    const options = parseReportOptions(request.query);
    const report = await runReport(
      request.app.locals.pool,
      request.params.reportType,
      options,
    );

    if (options.format === 'csv') {
      response
        .status(200)
        .type('text/csv')
        .set('Content-Disposition', `attachment; filename="gocofa-${request.params.reportType}-report.csv"`);
      return response.send(toCsv(report));
    }

    return response.json({
      report: report.report,
      filters: report.filters,
      pagination: report.pagination,
      columns: report.columns,
      rows: report.rows,
    });
  } catch (error) {
    if (error instanceof ValidationError) {
      return response.status(400).json({ error: error.message });
    }
    return next(error);
  }
});

export default router;
