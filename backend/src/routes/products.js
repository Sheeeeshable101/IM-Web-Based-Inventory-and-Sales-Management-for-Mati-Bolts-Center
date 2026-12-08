const express = require('express');
const db = require('../db');
const {
  HttpError,
  wrap,
  parseInput,
  positiveInteger,
  requireAdmin,
  requireStaff
} = require('./common');

const router = express.Router();
const sharedSchemas = import('../../../shared/schemas.js');

async function productValues(body, role) {
  if (Object.hasOwn(body || {}, 'stock_quantity')) {
    throw new HttpError(400, 'Use stock-in or stock adjustment to change inventory quantities.');
  }
  const hasPurchasePrice = Object.hasOwn(body || {}, 'purchase_price');
  if (role !== 'Admin' && hasPurchasePrice) {
    throw new HttpError(403, 'Only administrators can set or modify product purchase cost.');
  }
  const { productInputSchema } = await sharedSchemas;
  const values = parseInput(productInputSchema, body);
  const {
    sku,
    name,
    description,
    category_id: categoryId,
    supplier_id: supplierId,
    size,
    material,
    thread_type: threadType,
    grade_type: gradeType,
    purchase_price: purchasePrice,
    price,
    reorder_level: reorderLevel,
    active
  } = values;
  const record = {
    sku,
    product_name: name,
    description: description ?? null,
    category_id: categoryId,
    supplier_id: supplierId ?? null,
    size_spec: size,
    material,
    thread_type: threadType,
    grade_type: gradeType,
    unit_price: price,
    reorder_level: reorderLevel,
    active
  };
  if (role === 'Admin' && hasPurchasePrice) {
    record.purchase_price = purchasePrice ?? null;
  }
  return record;
}

router.get('/products', wrap(async (req, res) => {
  const isCustomer = req.user.role === 'Customer';
  const isAdmin = req.user.role === 'Admin';
  const { productSearchInputSchema } = await sharedSchemas;
  const search = parseInput(productSearchInputSchema, req.query);
  const result = await db.execute(db.client.rpc('api_search_products', {
    p_query: search.q || null,
    p_category_id: search.category_id ?? null,
    p_low_stock_only: !isCustomer && search.low === '1',
    p_available_only: isCustomer || search.available_only === '1',
    p_page: search.page,
    p_page_size: search.page_size,
    p_include_inactive: !isCustomer && search.include_inactive === '1'
  }));
  if (isCustomer) {
    result.items = result.items.map((product) => ({
      id: product.id,
      sku: product.sku,
      name: product.name,
      description: product.description || null,
      category_id: product.category_id,
      category_name: product.category_name,
      size: product.size,
      material: product.material,
      thread_type: product.thread_type,
      grade_type: product.grade_type,
      price: product.price,
      in_stock: true
    }));
  } else if (!isAdmin) {
    result.items = result.items.map((product) => {
      const safeProduct = { ...product };
      delete safeProduct.purchase_price;
      return safeProduct;
    });
  }
  res.json(result);
}));

router.post('/products', requireStaff, wrap(async (req, res) => {
  const values = await productValues(req.body, req.user.role);
  const product = await db.execute(db.client
    .from('product')
    .insert(values)
    .select('id:product_id')
    .single());
  res.locals.auditRecordId = product.id;
  res.status(201).json({ id: product.id });
}));

router.put('/products/:id', requireStaff, wrap(async (req, res) => {
  const values = await productValues(req.body, req.user.role);
  const [updated] = await db.execute(db.client
    .from('product')
    .update(values)
    .eq('product_id', positiveInteger(req.params.id, 'id'))
    .select('id:product_id'));
  if (!updated) throw new HttpError(404, 'Product not found.');
  res.json({ message: 'Product updated.' });
}));

router.delete('/products/:id', requireAdmin, wrap(async (req, res) => {
  const [deleted] = await db.execute(db.client
    .from('product')
    .delete()
    .eq('product_id', positiveInteger(req.params.id, 'id'))
    .select('id:product_id'));
  if (!deleted) throw new HttpError(404, 'Product not found.');
  res.status(204).end();
}));

module.exports = router;
