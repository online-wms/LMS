// Exact account names only. Do not match unrelated names such as Flow-X Logistics.
export const isTestName = value => /^flow[\s\p{Pd}]*x$/iu.test(String(value ?? '').trim())
export const isProduction = row => ![row.name,row.person,row.agency,row.dept].some(isTestName)
