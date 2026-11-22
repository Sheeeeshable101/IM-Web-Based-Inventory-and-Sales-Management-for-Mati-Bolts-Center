import { z } from 'zod';

const blankToNaN = (value) => (
  typeof value === 'string' && value.trim() === '' ? Number.NaN : value
);

const numberInput = (schema) => z.preprocess(blankToNaN, z.coerce.number().pipe(schema));
const positiveId = numberInput(z.number().int().positive('Choose a valid record.'));
const nullableId = z.preprocess(
  (value) => value === '' || value === undefined || value === null ? null : value,
  z.coerce.number().int().positive().nullable()
);
const nonNegativeInteger = numberInput(z.number().int().min(0, 'Must be a non-negative whole number.'));
const quantityInput = numberInput(z.number().int().positive('Quantity must be a positive whole number.'));
const moneyInput = numberInput(
  z.number()
    .finite()
    .min(0, 'Amount cannot be negative.')
    .max(9999999999.99, 'Amount is too large.')
    .refine((value) => Math.abs(value * 100 - Math.round(value * 100)) < 1e-8, 'Use at most two decimal places.')
);
const nonEmptyText = (label, max = 200) => z.string()
  .trim()
  .min(1, `${label} is required.`)
  .max(max, `${label} must be ${max} characters or fewer.`);
const optionalText = (max) => z.preprocess(
  (value) => value === '' || value === undefined ? null : value,
  z.string().trim().max(max).nullable()
);

export const productInputSchema = z.object({
  sku: nonEmptyText('SKU', 100),
  name: nonEmptyText('Product name', 200),
  category_id: positiveId,
  supplier_id: nullableId,
  size: nonEmptyText('Size', 100),
  material: nonEmptyText('Material', 100),
  thread_type: nonEmptyText('Thread type', 100),
  grade_type: nonEmptyText('Grade type', 100),
  price: moneyInput,
  reorder_level: nonNegativeInteger.optional().default(0)
}).strict();

export const orderInputSchema = z.object({
  customer_id: nullableId,
  status: z.enum(['Pending', 'Completed']).optional(),
  payment_method: optionalText(30),
  items: z.array(z.object({
    product_id: positiveId,
    quantity: quantityInput
  }).strict()).min(1, 'An order must contain at least one item.')
    .refine((items) => new Set(items.map((item) => item.product_id)).size === items.length, {
      message: 'Each product may only appear once in an order.'
    })
}).strict();

export const stockInInputSchema = z.object({
  product_id: positiveId,
  supplier_id: nullableId,
  quantity: quantityInput,
  cost_per_unit: moneyInput,
  notes: optionalText(500)
}).strict();

export const loginInputSchema = z.object({
  username: z.string().trim().min(1, 'Username is required.').max(32),
  password: z.string().min(1, 'Password is required.').max(255)
}).strict();

const passwordInput = z.string()
  .min(12, 'Password must be at least 12 characters.')
  .max(72, 'Password must be no more than 72 characters.')
  .refine((password) => new TextEncoder().encode(password).length <= 72, 'Password must be no more than 72 UTF-8 bytes.');

export const customerRegistrationInputSchema = z.object({
  name: nonEmptyText('Full name', 120),
  username: z.string()
    .trim()
    .min(3, 'Username must be at least 3 characters.')
    .max(32, 'Username must be no more than 32 characters.')
    .regex(/^[A-Za-z0-9._-]+$/, 'Use only letters, numbers, dots, underscores, or hyphens in the username.'),
  password: passwordInput,
  phone: optionalText(40),
  email: z.preprocess(
    (value) => value === '' || value === undefined ? null : value,
    z.string().trim().email('Enter a valid email address.').max(254).nullable()
  ),
  address: optionalText(200)
}).strict();

export const productSearchInputSchema = z.object({
  q: z.string().trim().max(100, 'Search must be 100 characters or fewer.').optional().default(''),
  category_id: nullableId,
  low: z.enum(['0', '1']).optional().default('0'),
  available_only: z.enum(['0', '1']).optional().default('0'),
  page: numberInput(z.number().int().min(1).max(100000)).optional().default(1),
  page_size: numberInput(z.number().int().min(1).max(100)).optional().default(25)
}).strict();
