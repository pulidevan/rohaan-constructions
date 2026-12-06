import { bhkLabel, statusLabel, sizeLabel, type Project } from './data';

const baseLoc = (p: Project) => p.location.split('(')[0].trim();

export function projectTitle(p: Project): string {
  const loc = baseLoc(p);
  if (p.type === 'plot') return `Residential Plots in ${loc}, Chennai | Rohaan`;
  if (p.type === 'commercial') return `${p.name} | Commercial Space in ${loc}, Chennai`;
  return `${p.name} | ${bhkLabel(p)} Flats in ${loc}`;
}

export function projectDescription(p: Project): string {
  const what = p.type === 'residential' ? `${bhkLabel(p)} apartments` : p.type === 'plot' ? 'residential plots' : 'commercial spaces';
  const tail = p.status === 'sold-out' ? 'Sold out: see similar homes.' : 'RERA approved. Get the price sheet.';
  const full = `${p.name} by Rohaan Constructions: ${what}, ${sizeLabel(p)} in ${p.location}, Chennai. ${statusLabel[p.status]}. ${tail}`;
  if (full.length <= 155) return full;
  const short = `${p.name}: ${what.replace('apartments', 'flats')}, ${sizeLabel(p)} in ${p.location}, Chennai. ${statusLabel[p.status]}. ${tail}`;
  return short.length <= 155 ? short : short.replace(', Chennai', '');
}
