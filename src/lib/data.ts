import type { ImageMetadata } from 'astro';
import projectsJson from '../content/projects.json';
import siteJson from '../content/site.json';

export type Status = 'pre-launch' | 'ongoing' | 'for-sale' | 'sold-out';
export type PType = 'residential' | 'commercial' | 'plot';

export interface Project {
  slug: string;
  name: string;
  location: string;
  landmark: string | null;
  type: PType;
  status: Status;
  bhk: number[];
  size_sqft: string;
  structure: string | null;
  units: number | null;
  image: string | null;
  image_alt: string;
  campaign_page: boolean;
  rera: string | null;
  amenities: string[];
  map_query: string;
}

export const site = siteJson;

/** Site sub-path ('' on Hostinger, '/rohaan-constructions' on GitHub Pages). Use u('/path/') for every internal link. */
export const BASE = import.meta.env.BASE_URL.replace(/\/$/, '');
export const u = (path: string): string => BASE + path;
export const projects = projectsJson as Project[];
export const liveProjects = projects.filter((p) => p.status !== 'sold-out');
export const campaignProjects = projects.filter((p) => p.campaign_page);

const images = import.meta.glob<{ default: ImageMetadata }>('../assets/projects/*', { eager: true });
export function projectImage(p: Project): ImageMetadata | undefined {
  return p.image ? images[`../assets/projects/${p.image}`]?.default : undefined;
}

export const statusLabel: Record<Status, string> = {
  'pre-launch': 'Pre-launch',
  ongoing: 'Ongoing',
  'for-sale': 'For Sale',
  'sold-out': 'Sold Out',
};

/** Status chip group used by the project filter: pre-launch counts as "For Sale". */
export const statusGroup: Record<Status, string> = {
  'pre-launch': 'for-sale',
  'for-sale': 'for-sale',
  ongoing: 'ongoing',
  'sold-out': 'sold-out',
};

export const typeLabel: Record<PType, string> = {
  residential: 'Apartments',
  commercial: 'Commercial',
  plot: 'Plots',
};

export function bhkLabel(p: Project): string {
  if (p.type === 'plot') return 'Residential plots';
  if (p.type === 'commercial') return 'Commercial spaces';
  if (!p.bhk.length) return typeLabel[p.type];
  const parts = p.bhk.map(String);
  const last = parts.pop();
  return (parts.length ? parts.join(', ') + ' & ' : '') + last + ' BHK';
}

export function sizeLabel(p: Project): string {
  return `${p.size_sqft} sq.ft`;
}

/** Base locality used by the search filter, e.g. "Perumbakkam (Jalladianpet)" → "perumbakkam". */
export function locKey(p: Project): string {
  return p.location.split('(')[0].trim().toLowerCase();
}

export const locations = [...new Set(projects.map((p) => p.location.split('(')[0].trim()))].sort();

/** Integer BHK values used by the search filter (2.5 counts as 2 and 3). */
export function bhkKeys(p: Project): number[] {
  return [...new Set(p.bhk.flatMap((b) => (Number.isInteger(b) ? [b] : [Math.floor(b), Math.ceil(b)])))];
}

export function similarHref(p: Project): string {
  const hasLive = liveProjects.some((l) => locKey(l) === locKey(p));
  return hasLive ? u(`/projects/?loc=${encodeURIComponent(locKey(p))}`) : u('/projects/?status=available');
}

export const primaryPhone = site.phones.find((ph) => ph.primary) ?? site.phones[0];
export const visiblePhones = site.phones.filter((ph) => ph.show);

export function waLink(text: string = site.whatsapp_default_text): string {
  return `https://wa.me/${site.whatsapp}?text=${encodeURIComponent(text)}`;
}

export function projectWaText(p?: Project): string {
  return p ? `Hi Rohaan Constructions, I am interested in ${p.name}, ${p.location}` : site.whatsapp_default_text;
}

export function abs(path: string): string {
  return new URL(path, site.site_url).toString();
}
