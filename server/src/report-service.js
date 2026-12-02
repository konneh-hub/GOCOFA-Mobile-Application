import { ValidationError } from './validation.js';

const datePattern = /^\d{4}-\d{2}-\d{2}$/;

const reportDefinitions = {
  farmers: {
    resource: 'module_farmer_management',
    dateColumn: 'farmers.created_at',
    from: `FROM farmers
      LEFT JOIN provinces ON provinces.id = farmers.province_id
      LEFT JOIN chiefdoms
        ON chiefdoms.id = farmers.chiefdom_id
       AND chiefdoms.province_id = farmers.province_id
      LEFT JOIN users AS registrar ON registrar.id = farmers.registered_by
      LEFT JOIN users AS reviewer ON reviewer.id = farmers.reviewed_by`,
    columns: [
      ['farmerId', 'farmers.id'],
      ['fullName', 'farmers.full_name'],
      ['phoneNumber', 'farmers.phone_number'],
      ['province', 'provinces.name'],
      ['chiefdom', 'chiefdoms.name'],
      ['community', 'farmers.community'],
      ['cooperativeName', 'farmers.cooperative_name'],
      ['verificationStatus', 'farmers.verification_status'],
      ['rejectionReason', 'farmers.rejection_reason'],
      ['registeredBy', 'registrar.full_name'],
      ['reviewedBy', 'reviewer.full_name'],
      ['createdAt', 'farmers.created_at'],
      ['reviewedAt', 'farmers.reviewed_at'],
    ],
  },
  farms: {
    resource: 'module_farm_gps_mapping',
    dateColumn: 'farms.created_at',
    from: `FROM farms
      JOIN farmers ON farmers.id = farms.farmer_id
      LEFT JOIN users AS registrar ON registrar.id = farms.registered_by
      LEFT JOIN users AS reviewer ON reviewer.id = farms.reviewed_by`,
    columns: [
      ['farmId', 'farms.id'],
      ['farmCode', 'farms.farm_code'],
      ['farmerName', 'farmers.full_name'],
      ['farmerPhone', 'farmers.phone_number'],
      ['areaHectares', 'farms.area_hectares'],
      ['latitude', 'farms.latitude'],
      ['longitude', 'farms.longitude'],
      ['verificationStatus', 'farms.verification_status'],
      ['rejectionReason', 'farms.rejection_reason'],
      ['registeredBy', 'registrar.full_name'],
      ['reviewedBy', 'reviewer.full_name'],
      ['createdAt', 'farms.created_at'],
      ['reviewedAt', 'farms.reviewed_at'],
    ],
  },
  'cocoa-purchases': {
    resource: 'module_cocoa_purchasing',
    dateColumn: 'purchases.created_at',
    from: `FROM cocoa_purchases AS purchases
      JOIN farmers ON farmers.id = purchases.farmer_id
      LEFT JOIN farms ON farms.id = purchases.farm_id
      LEFT JOIN users AS agent ON agent.id = purchases.purchased_by
      LEFT JOIN users AS reviewer ON reviewer.id = purchases.reviewed_by`,
    columns: [
      ['purchaseId', 'purchases.id'],
      ['transactionId', 'purchases.transaction_id'],
      ['farmerName', 'farmers.full_name'],
      ['farmerPhone', 'farmers.phone_number'],
      ['farmCode', 'farms.farm_code'],
      ['quantityKg', 'purchases.quantity_kg'],
      ['costPerKg', 'purchases.cost_per_kg'],
      ['totalCost', 'purchases.total_cost'],
      ['paymentMethod', 'purchases.payment_method'],
      ['paymentProvider', 'purchases.payment_provider'],
      ['verificationStatus', 'purchases.verification_status'],
      ['rejectionReason', 'purchases.rejection_reason'],
      ['agentName', 'agent.full_name'],
      ['reviewedBy', 'reviewer.full_name'],
      ['createdAt', 'purchases.created_at'],
      ['reviewedAt', 'purchases.reviewed_at'],
    ],
  },
  inventory: {
    resource: 'module_inventory_management',
    dateColumn: 'receipts.received_at',
    from: `FROM inventory_receipts AS receipts
      JOIN cocoa_purchases AS purchases ON purchases.id = receipts.purchase_id
      JOIN farmers ON farmers.id = purchases.farmer_id
      LEFT JOIN users AS receiver ON receiver.id = receipts.received_by
      LEFT JOIN LATERAL (
        SELECT COALESCE(SUM(products.quantity_kg), 0) AS allocated_quantity_kg
        FROM products
        WHERE products.source_receipt_id = receipts.id
          AND products.verification_status IN ('pending', 'verified')
      ) AS allocations ON TRUE`,
    columns: [
      ['receiptId', 'receipts.id'],
      ['receiptNumber', 'receipts.receipt_number'],
      ['purchaseTransactionId', 'purchases.transaction_id'],
      ['farmerName', 'farmers.full_name'],
      ['receivedQuantityKg', 'purchases.quantity_kg'],
      ['allocatedQuantityKg', 'allocations.allocated_quantity_kg'],
      ['unallocatedQuantityKg', 'GREATEST(purchases.quantity_kg - allocations.allocated_quantity_kg, 0)'],
      ['receivedBy', 'receiver.full_name'],
      ['receivedAt', 'receipts.received_at'],
    ],
  },
  products: {
    resource: 'module_product_management',
    dateColumn: 'products.created_at',
    from: `FROM products
      LEFT JOIN inventory_receipts AS receipts ON receipts.id = products.source_receipt_id
      LEFT JOIN users AS submitter ON submitter.id = products.submitted_by
      LEFT JOIN users AS reviewer ON reviewer.id = products.reviewed_by`,
    columns: [
      ['productId', 'products.id'],
      ['productCode', 'products.product_code'],
      ['name', 'products.name'],
      ['originDistrict', 'products.origin_district'],
      ['originChiefdom', 'products.origin_chiefdom'],
      ['originCommunity', 'products.origin_community'],
      ['quantityKg', 'products.quantity_kg'],
      ['fulfilledQuantityKg', 'products.fulfilled_quantity_kg'],
      ['remainingQuantityKg', 'GREATEST(products.quantity_kg - products.fulfilled_quantity_kg, 0)'],
      ['pricePerKg', 'products.price_per_kg'],
      ['available', 'products.available'],
      ['verificationStatus', 'products.verification_status'],
      ['rejectionReason', 'products.rejection_reason'],
      ['receiptNumber', 'receipts.receipt_number'],
      ['submittedBy', 'submitter.full_name'],
      ['reviewedBy', 'reviewer.full_name'],
      ['createdAt', 'products.created_at'],
      ['reviewedAt', 'products.reviewed_at'],
    ],
  },
  'marketplace-orders': {
    resource: 'module_order_management',
    dateColumn: 'orders.created_at',
    from: `FROM marketplace_order_requests AS orders
      JOIN users AS buyer ON buyer.id = orders.buyer_id
      LEFT JOIN users AS reviewer ON reviewer.id = orders.reviewed_by`,
    columns: [
      ['orderId', 'orders.id'],
      ['orderNumber', 'orders.order_number'],
      ['buyerName', 'buyer.full_name'],
      ['buyerEmail', 'buyer.email'],
      ['productCode', 'orders.product_code'],
      ['productName', 'orders.product_name'],
      ['quantityKg', 'orders.quantity_kg'],
      ['pricePerKg', 'orders.price_per_kg'],
      ['totalCost', 'orders.total_cost'],
      ['status', 'orders.status'],
      ['rejectionReason', 'orders.rejection_reason'],
      ['reviewedBy', 'reviewer.full_name'],
      ['createdAt', 'orders.created_at'],
      ['reviewedAt', 'orders.reviewed_at'],
    ],
  },
  'agent-performance': {
    resource: 'agents',
    dateColumn: 'purchases.created_at',
    from: `FROM agent_profiles AS profiles
      JOIN users ON users.id = profiles.user_id
      LEFT JOIN cocoa_purchases AS purchases ON purchases.purchased_by = users.id`,
    columns: [
      ['agentId', 'users.id'],
      ['agentName', 'users.full_name'],
      ['employeeCode', 'profiles.employee_code'],
      ['assignedArea', 'profiles.assigned_area'],
      ['profileStatus', 'profiles.status'],
      ['purchaseCount', 'COUNT(purchases.id)::int'],
      ['totalQuantityKg', 'COALESCE(SUM(purchases.quantity_kg), 0)'],
      ['verifiedQuantityKg', 'COALESCE(SUM(purchases.quantity_kg) FILTER (WHERE purchases.verification_status = \'verified\'), 0)'],
      ['pendingPurchases', 'COUNT(purchases.id) FILTER (WHERE purchases.verification_status = \'pending\')::int'],
      ['rejectedPurchases', 'COUNT(purchases.id) FILTER (WHERE purchases.verification_status = \'rejected\')::int'],
    ],
    groupBy: 'GROUP BY users.id, users.full_name, profiles.employee_code, profiles.assigned_area, profiles.status',
    havingDate: true,
  },
  'field-officer-performance': {
    resource: 'field_officers',
    dateColumn: 'farms.created_at',
    from: `FROM field_officer_profiles AS profiles
      JOIN users ON users.id = profiles.user_id
      LEFT JOIN farmers ON farmers.registered_by = users.id
      LEFT JOIN farms ON farms.registered_by = users.id`,
    columns: [
      ['fieldOfficerId', 'users.id'],
      ['fieldOfficerName', 'users.full_name'],
      ['employeeCode', 'profiles.employee_code'],
      ['assignedArea', 'profiles.assigned_area'],
      ['specialization', 'profiles.specialization'],
      ['profileStatus', 'profiles.status'],
      ['farmersRegistered', 'COUNT(DISTINCT farmers.id)::int'],
      ['farmsRegistered', 'COUNT(DISTINCT farms.id)::int'],
      ['verifiedFarms', 'COUNT(DISTINCT farms.id) FILTER (WHERE farms.verification_status = \'verified\')::int'],
      ['pendingFarms', 'COUNT(DISTINCT farms.id) FILTER (WHERE farms.verification_status = \'pending\')::int'],
    ],
    groupBy: 'GROUP BY users.id, users.full_name, profiles.employee_code, profiles.assigned_area, profiles.specialization, profiles.status',
    havingDate: true,
  },
};

export function getReportDefinition(reportType) {
  return reportDefinitions[reportType] ?? null;
}

export function parseReportOptions(query = {}) {
  const { from, to, page = '1', pageSize = '25', format = 'json' } = query;
  if (from !== undefined && (typeof from !== 'string' || !isValidDate(from))) {
    throw new ValidationError('from must be a valid date in YYYY-MM-DD format.');
  }
  if (to !== undefined && (typeof to !== 'string' || !isValidDate(to))) {
    throw new ValidationError('to must be a valid date in YYYY-MM-DD format.');
  }
  if (from && to && from > to) {
    throw new ValidationError('from must be earlier than or equal to to.');
  }
  const parsedPage = parsePositiveInteger(page, 'page', 1, 1000000);
  const parsedPageSize = parsePositiveInteger(pageSize, 'pageSize', 25, 100);
  if (!['json', 'csv'].includes(format)) {
    throw new ValidationError('format must be json or csv.');
  }
  return { from: from ?? null, to: to ?? null, page: parsedPage, pageSize: parsedPageSize, format };
}

export async function runReport(pool, reportType, options) {
  const definition = getReportDefinition(reportType);
  if (!definition) throw new ValidationError('Unsupported report type.');

  const filters = [];
  const values = [];
  if (options.from) {
    values.push(options.from);
    filters.push(`${definition.dateColumn} >= $1::date`);
  }
  if (options.to) {
    values.push(options.to);
    filters.push(`${definition.dateColumn} < $${values.length}::date + INTERVAL '1 day'`);
  }

  let fromClause = definition.from;
  if (definition.havingDate) {
    if (reportType === 'agent-performance') {
      const conditions = [];
      if (options.from) conditions.push('purchases.created_at >= $1::date');
      if (options.to) conditions.push(`purchases.created_at < $${values.length}::date + INTERVAL '1 day'`);
      if (conditions.length) {
        fromClause = fromClause.replace(
          'LEFT JOIN cocoa_purchases AS purchases ON purchases.purchased_by = users.id',
          `LEFT JOIN cocoa_purchases AS purchases ON purchases.purchased_by = users.id AND ${conditions.join(' AND ')}`,
        );
      }
    } else if (reportType === 'field-officer-performance') {
      const farmerConditions = [];
      const farmConditions = [];
      if (options.from) {
        farmerConditions.push('farmers.created_at >= $1::date');
        farmConditions.push('farms.created_at >= $1::date');
      }
      if (options.to) {
        farmerConditions.push(`farmers.created_at < $${values.length}::date + INTERVAL '1 day'`);
        farmConditions.push(`farms.created_at < $${values.length}::date + INTERVAL '1 day'`);
      }
      if (farmerConditions.length) {
        fromClause = fromClause
          .replace(
            'LEFT JOIN farmers ON farmers.registered_by = users.id',
            `LEFT JOIN farmers ON farmers.registered_by = users.id AND ${farmerConditions.join(' AND ')}`,
          )
          .replace(
            'LEFT JOIN farms ON farms.registered_by = users.id',
            `LEFT JOIN farms ON farms.registered_by = users.id AND ${farmConditions.join(' AND ')}`,
          );
      }
    }
  } else if (filters.length) {
    fromClause += ` WHERE ${filters.join(' AND ')}`;
  }

  const projection = definition.columns.map(([alias, expression]) => `${expression} AS "${alias}"`).join(', ');
  const countSql = `SELECT COUNT(*)::int AS total ${fromClause} ${definition.groupBy ? ` ${definition.groupBy}` : ''}`;
  const countResult = await pool.query(countSql, values);
  const total = definition.groupBy ? countResult.rowCount : Number(countResult.rows[0]?.total ?? 0);

  const rowValues = [...values, options.pageSize, (options.page - 1) * options.pageSize];
  const pageSql = `SELECT ${projection} ${fromClause}
    ${definition.groupBy ?? ''}
    ORDER BY ${definition.groupBy ? '2' : definition.dateColumn} DESC NULLS LAST
    LIMIT $${rowValues.length - 1} OFFSET $${rowValues.length}`;
  const result = await pool.query(pageSql, rowValues);

  return {
    report: reportType,
    filters: { from: options.from, to: options.to },
    pagination: {
      page: options.page,
      pageSize: options.pageSize,
      total,
      totalPages: Math.ceil(total / options.pageSize),
    },
    columns: definition.columns.map(([alias]) => alias),
    rows: result.rows,
  };
}

export function toCsv(report) {
  const rows = report.rows;
  const headers = report.columns ?? (rows.length ? Object.keys(rows[0]) : []);
  if (headers.length === 0) return '';
  const escapeCell = (value) => {
    let text = value == null ? '' : value instanceof Date ? value.toISOString() : String(value);
    if (typeof value === 'string' && /^[\\u0000-\\u0020]*[=+\\-@]/.test(text)) text = `'${text}`;
    return `"${text.replaceAll('"', '""')}"`;
  };
  return [
    headers.map(escapeCell).join(','),
    ...rows.map((row) => headers.map((header) => escapeCell(row[header])).join(',')),
  ].join('\r\n');
}

function isValidDate(value) {
  if (!datePattern.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}

function parsePositiveInteger(value, label, fallback, maximum) {
  if (value === undefined) return fallback;
  if (typeof value !== 'string' || !/^\d+$/.test(value)) {
    throw new ValidationError(`${label} must be a positive integer.`);
  }
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number < 1 || number > maximum) {
    throw new ValidationError(`${label} must be between 1 and ${maximum}.`);
  }
  return number;
}
