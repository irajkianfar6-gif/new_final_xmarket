import { COMPANY_PRICES_DATA } from './company-prices-data.ts';

export interface CompanyPriceFigure {
  value: number;
  unit: string;
  context: string;
  url: string;
  title?: string;
}

export interface CompanyPriceResult {
  id: string;
  name: string;
  nameFa?: string;
  product?: string;
  sources: string[];
  extractedAt: string;
  documents: { url: string; title: string }[];
  figures: CompanyPriceFigure[];
  errors: string[];
  status: 'found' | 'not_found';
}

export interface CompanyPricesPayload {
  generatedAt: string;
  method: string;
  companies: CompanyPriceResult[];
  summary: { companies: number; withCandidates: number; totalCandidates: number };
}

export function companyPricesPayload(): CompanyPricesPayload {
  return COMPANY_PRICES_DATA;
}