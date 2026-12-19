export const stockLimit = 2147483647

const wholeNumber = new Intl.NumberFormat('en-TH')
const bangkokDateTime = new Intl.DateTimeFormat('en-GB', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Asia/Bangkok',
})

export function formatQuantity(quantity: number | bigint) {
  return wholeNumber.format(quantity)
}

export function formatMovementDate(timestamp: string) {
  return bangkokDateTime.format(new Date(timestamp))
}

export function positiveInteger(value: string) {
  const quantity = Number(value)
  return /^\d+$/.test(value) && Number.isInteger(quantity) && quantity > 0 && quantity <= stockLimit ? quantity : null
}
