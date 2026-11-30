// Stable category IDs keep income classification identical in SQLite, IndexedDB and cloud sync.
export const INCOME_SOURCES = [
  ['10000000-0000-4000-8000-000000000001', 'Salary', "💼"],
  ['10000000-0000-4000-8000-000000000002', 'Loan received', "🏦"],
  ['10000000-0000-4000-8000-000000000003', 'Owed money repaid', "🤝"],
  ['10000000-0000-4000-8000-000000000004', 'Freelance', "💻"],
  ['10000000-0000-4000-8000-000000000005', 'Other money received', "💰"],
  ['10000000-0000-4000-8000-000000000006', 'Bank Balance', "🏦"],
] as const;
export const isIncomeCategory = (category: string | { _id: string }) => INCOME_SOURCES.some(([id]) => id === (typeof category === 'string' ? category : category._id));
export const incomeLabel = (name: string) => name.replace(/^Income: /, '');
export const reservedIncomeName = (name: string) => /^income\s*:/i.test(name.trim());
export const isValidCategoryIcon = (icon: string) =>
  icon.length <= 16 || (/^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(icon) && icon.length <= 8192);
