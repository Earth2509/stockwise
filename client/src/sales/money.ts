const wholeNumber = new Intl.NumberFormat('en-TH')

export function toCents(amount: string) {
  const [whole, fraction = ''] = amount.replace(/^-/, '').split('.')
  const cents = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'))
  return amount.startsWith('-') ? -cents : cents
}

export function formatCents(cents: bigint) {
  const absolute = cents < 0n ? -cents : cents
  const whole = wholeNumber.format(absolute / 100n)
  const fraction = String(absolute % 100n).padStart(2, '0')
  return `${cents < 0n ? '-' : ''}${whole}.${fraction}`
}

export function formatMoney(amount: string) {
  return formatCents(toCents(amount))
}
