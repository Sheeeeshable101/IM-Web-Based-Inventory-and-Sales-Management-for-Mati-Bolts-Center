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

async function productValues(body) {
  if (Object.hasOwn(body || {}, 'stock_quantity')) {
    throw new HttpError(400, 'Use the stock-in endpoint to change inventory quantities.');
  }
  const { productInputSchema } = await sharedSchemas;
  const values = parseInput(productInputSchema, body);
  const {
    sku,
    name,
    category_id: categoryId,
    supplier_id: supplierId,
    size,
    material,
    thread_type: threadType,
    grade_type: gradeType,
    price,
    reorder_level: reorderLevel
  } = values;
  return {
    sku,
    product_name: name,
    category_id: categoryId,
    supplier_id: supplierId ?? null,
    size_spec: size,
    material,
    thread_type: threadType,
    grade_type: gradeType,
    unit_price: price,
    reorder_level: reorderLevel
  };
}

router.get('/products', wrap(async (req, res) => {
  const isCustomer = req.user.role === 'Customer';
  const { productSearchInputSchema } = await sharedSchemas;
  const search = parseInput(productSearchInputSchema, req.query);
  const result = await db.execute(db.client.rpc('api_search_products', {
    p_query: search.q || null,
    p_category_id: search.category_id ?? null,
    p_low_stock_only: !isCustomer && search.low === '1',
    p_available_only: isCustomer || search.available_only === '1',
    p_page: search.page,
    p_page_size: search.page_size
  }));
  if (isCustomer) {
    result.items = result.items.map((product) => ({
      id: product.id,
      sku: product.sku,
      name: product.name,
      category_id: product.category_id,
      category_name: product.category_name,
      size: product.size,
      material: product.material,
      thread_type: product.thread_type,
      grade_type: product.grade_type,
      price: product.price,
      in_stock: true
    }));
  }
  res.json(result);
}));

router.post('/products', requireStaff, wrap(async (req, res) => {
  const values = await productValues(req.body);
  const product = await db.execute(db.client
    .from('product')
    .insert(values)
    .select('id:product_id')
    .single());
  res.status(201).json({ id: product.id });
}));

router.put('/products/:id', requireStaff, wrap(async (req, res) => {
  const values = await productValues(req.body);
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
