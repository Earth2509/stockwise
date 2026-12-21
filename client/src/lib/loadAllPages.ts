const pageSize = 100

export async function loadAllPages<T>(fetchPage: (limit: number, offset: number) => Promise<T[]>) {
  const records: T[] = []
  for (let offset = 0; ; offset += pageSize) {
    const page = await fetchPage(pageSize, offset)
    records.push(...page)
    if (page.length < pageSize) return records
  }
}
