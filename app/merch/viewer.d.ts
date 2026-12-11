export interface MerchItem {
  rowId: string;
  caseId: string;
  archiveCaseId?: string;
  name: string;
  form: string;
  kind: string;
  brand: string;
  title: string;
  entity: string;
  entityType: string;
  year: number;
  month: number | null;
  date: string;
  access: string;
  channel: string;
  notes: string;
  evidenceText: string;
  evidenceUrls: readonly string[];
}

export interface MerchCatalog {
  rows: readonly MerchItem[];
  checkedThrough?: string;
  stats: {
    brands: number;
    coveredCases: number;
    rows: number;
    forms: number;
    kindCounts: Readonly<Record<string, number>>;
  };
  kinds: readonly string[];
  roles: readonly string[];
  sources: Readonly<Record<string, { title?: string; publisher?: string; publishedDate?: string }>>;
}

export interface MerchPicture {
  id: string;
  caseId: string;
  archiveCaseId?: string;
  itemNames: readonly string[];
  caption: string;
  credit: string;
  brand: string;
  title: string;
  page: string;
  url: string;
}

export function mountMerchViewer(
  root: HTMLElement,
  catalog: MerchCatalog,
  pictures: readonly MerchPicture[],
  styles: Record<string, string>,
): () => void;
