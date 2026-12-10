export function phoneDigits(value) {
  return String(value ?? '').replace(/\D/g, '').slice(0, 12);
}

export function formatPhoneForApi(value) {
  let digits = phoneDigits(value);
  if (digits.startsWith('0')) digits = `63${digits.slice(1)}`;
  else if (!digits.startsWith('63')) digits = `63${digits}`;

  if (!/^63\d{10}$/.test(digits)) return value;
  return `+${digits.slice(0, 2)} ${digits.slice(2, 5)}-${digits.slice(5, 8)}-${digits.slice(8)}`;
}
