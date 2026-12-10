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
const nonZeroInteger = numberInput(
  z.number().int().refine((value) => value !== 0, 'Adjustment quantity must be a non-zero whole number.')
);
const quantityInput = numberInput(z.number().int().positive('Quantity must be a positive whole number.'));
const moneyNumber = z.number()
  .finite()
  .min(0, 'Amount cannot be negative.')
  .max(9999999999.99, 'Amount is too large.')
  .refine((value) => Math.abs(value * 100 - Math.round(value * 100)) < 1e-8, 'Use at most two decimal places.');
const moneyInput = numberInput(moneyNumber);
const optionalDefaultMoney = z.preprocess(
  (value) => value === '' || value === undefined || value === null ? 0 : value,
  z.coerce.number().pipe(moneyNumber)
);
const taxRateNumber = z.number()
  .finite()
  .min(0, 'Tax rate cannot be negative.')
  .max(100, 'Tax rate cannot exceed 100%.')
  .refine((value) => Math.abs(value * 100 - Math.round(value * 100)) < 1e-8, 'Use at most two decimal places for tax rate.');
const optionalTaxRate = z.preprocess(
  (value) => value === '' || value === undefined || value === null ? 0 : value,
  z.coerce.number().pipe(taxRateNumber)
);
const booleanInput = z.preprocess((value) => {
  if (value === undefined || value === null || value === '') return true;
  if (value === true || value === 'true') return true;
  if (value === false || value === 'false') return false;
  return value;
}, z.boolean({ invalid_type_error: 'Active status must be true or false.' }));

const nonEmptyText = (label, max = 200) => z.string()
  .trim()
  .min(1, `${label} is required.`)
  .max(max, `${label} must be ${max} characters or fewer.`);
const optionalText = (max) => z.preprocess(
  (value) => value === '' || value === undefined ? null : value,
  z.string().trim().max(max).nullable()
);
const optionalReceivedDateTime = z.preprocess(
  (value) => value === '' || value === undefined || value === null ? null : String(value).trim(),
  z.string()
    .regex(
      /^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2})?)?$/,
      'Received date must use YYYY-MM-DD or YYYY-MM-DDTHH:MM format.'
    )
    .refine((value) => {
      const [datePart, timePart] = value.split(/[T ]/);
      const [year, month, day] = datePart.split('-').map(Number);
      const parsed = new Date(Date.UTC(year, month - 1, day));
      if (parsed.getUTCFullYear() !== year || parsed.getUTCMonth() !== month - 1 || parsed.getUTCDate() !== day) {
        return false;
      }
      if (!timePart) return true;
      const [hour, minute, second = 0] = timePart.split(':').map(Number);
      return hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59 && second >= 0 && second <= 59;
    }, 'Enter a valid received date and time.')
    .transform((value) => value.length === 10 ? `${value} 00:00:00` : value.replace('T', ' '))
    .nullable()
);

export const productInputSchema = z.object({
  sku: nonEmptyText('SKU', 100),
  name: nonEmptyText('Product name', 200),
  description: optionalText(500),
  category_id: positiveId,
  supplier_id: nullableId,
  size: nonEmptyText('Size', 100),
  material: nonEmptyText('Material', 100),
  thread_type: nonEmptyText('Thread type', 100),
  grade_type: nonEmptyText('Grade type', 100),
  purchase_price: z.preprocess(
    (value) => value === '' || value === null ? null : value,
    z.union([z.null(), z.coerce.number().pipe(moneyNumber)]).optional()
  ),
  price: moneyInput,
  reorder_level: nonNegativeInteger.optional().default(0),
  active: booleanInput.optional().default(true)
}).strict();

export const orderInputSchema = z.object({
  customer_id: nullableId,
  status: z.enum(['Pending', 'Completed']).optional(),
  payment_method: optionalText(30),
  discount_amount: optionalDefaultMoney.optional().default(0),
  tax_rate: optionalTaxRate.optional().default(0),
  items: z.array(z.object({
    product_id: positiveId,
    quantity: quantityInput
  }).strict()).min(1, 'An order must contain at least one item.')
    .refine((items) => new Set(items.map((item) => item.product_id)).size === items.length, {
      message: 'Each product may only appear once in an order.'
    })
}).strict();

export const SUPPORT_TICKET_STATUSES = ['Unprocessed', 'Pending', 'Finished', 'Stashed'];

export const supportTicketInputSchema = z.object({
  subject: nonEmptyText('Subject', 120),
  concern: nonEmptyText('Concern', 4000)
}).strict();

export const supportTicketUpdateSchema = z.object({
  status: z.enum(SUPPORT_TICKET_STATUSES)
}).strict();

export const supportTicketMessageInputSchema = z.object({
  body: nonEmptyText('Message', 4000)
}).strict();

export const stockInInputSchema = z.object({
  product_id: positiveId,
  supplier_id: nullableId,
  quantity: quantityInput,
  cost_per_unit: moneyInput,
  date_received: optionalReceivedDateTime,
  notes: optionalText(500)
}).strict();

export const stockAdjustmentInputSchema = z.object({
  product_id: positiveId,
  quantity_delta: nonZeroInteger,
  reason: nonEmptyText('Reason', 300)
}).strict();

export const loginInputSchema = z.object({
  username: z.string().trim().min(1, 'Username is required.').max(32),
  password: z.string().min(1, 'Password is required.').max(255)
}).strict();

const passwordInput = z.string()
  .min(12, 'Password must be at least 12 characters.')
  .max(72, 'Password must be no more than 72 characters.')
  .refine((password) => new TextEncoder().encode(password).length <= 72, 'Password must be no more than 72 UTF-8 bytes.');

export const PH_PHONE_REGEX = /^\+63 9\d{2}-\d{3}-\d{4}$/;
export const PH_PHONE_MESSAGE = 'Phone must use the +63 9XX-XXX-XXXX format (for example, +63 917-123-4567).';

export const phPhoneInput = z.string()
  .trim()
  .min(1, 'Phone is required.')
  .regex(PH_PHONE_REGEX, PH_PHONE_MESSAGE);

export const customerRegistrationInputSchema = z.object({
  name: nonEmptyText('Full name', 120),
  username: z.string()
    .trim()
    .min(3, 'Username must be at least 3 characters.')
    .max(32, 'Username must be no more than 32 characters.')
    .regex(/^[A-Za-z0-9._-]+$/, 'Use only letters, numbers, dots, underscores, or hyphens in the username.'),
  password: passwordInput,
  phone: phPhoneInput,
  email: z.preprocess(
    (value) => typeof value === 'string' ? value.trim() : value,
    z.string().min(1, 'Email is required.').email('Enter a valid email address.').max(254)
  ),
  address: nonEmptyText('Address', 200)
}).strict();

export const productSearchInputSchema = z.object({
  q: z.string().trim().max(100, 'Search must be 100 characters or fewer.').optional().default(''),
  category_id: nullableId,
  low: z.enum(['0', '1']).optional().default('0'),
  available_only: z.enum(['0', '1']).optional().default('0'),
  include_inactive: z.enum(['0', '1']).optional().default('0'),
  page: numberInput(z.number().int().min(1).max(100000)).optional().default(1),
  page_size: numberInput(z.number().int().min(1).max(100)).optional().default(25)
}).strict();
