import { getImage } from 'astro:assets';
import logo from '../assets/logo.png';
import { site, abs, primaryPhone, visiblePhones, statusLabel, bhkLabel, type Project } from './data';

const a = site.address;
export const postalAddress = {
  '@type': 'PostalAddress',
  streetAddress: a.line,
  addressLocality: `${a.locality}, ${a.city}`,
  addressRegion: a.region,
  postalCode: a.postal_code,
  addressCountry: a.country,
};

export async function orgSchema() {
  const l = await getImage({ src: logo, width: 600, format: 'png' });
  return {
    '@context': 'https://schema.org',
    '@type': ['Organization', 'RealEstateAgent'],
    '@id': abs('/#org'),
    name: site.short_name,
    legalName: site.brand,
    url: abs('/'),
    logo: abs(l.src),
    image: abs('/og-default.jpg'),
    foundingDate: String(site.founded),
    telephone: primaryPhone.tel,
    email: site.email,
    address: postalAddress,
    areaServed: ['Perumbakkam', 'Medavakkam', 'Madipakkam', 'Velachery'].map((n) => ({ '@type': 'Place', name: `${n}, Chennai` })),
    contactPoint: visiblePhones.map((ph) => ({ '@type': 'ContactPoint', telephone: ph.tel, contactType: 'sales', areaServed: 'IN', availableLanguage: ['en', 'ta'] })),
    sameAs: Object.values(site.socials),
  };
}

export function breadcrumbSchema(items: { name: string; path: string }[]) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((it, i) => ({ '@type': 'ListItem', position: i + 1, name: it.name, item: abs(it.path) })),
  };
}

export function projectSchema(p: Project, image?: string) {
  return {
    '@context': 'https://schema.org',
    '@type': p.type === 'residential' ? 'ApartmentComplex' : 'Place',
    name: p.name,
    url: abs(`/projects/${p.slug}/`),
    description: `${p.name}: ${bhkLabel(p)}, ${p.size_sqft} sq.ft in ${p.location}, Chennai. Status: ${statusLabel[p.status]}.`,
    ...(image ? { image } : {}),
    ...(p.units && p.type === 'residential' ? { numberOfAccommodationUnits: p.units } : {}),
    address: { '@type': 'PostalAddress', addressLocality: `${p.location}, Chennai`, addressRegion: 'Tamil Nadu', addressCountry: 'IN' },
    containedInPlace: { '@type': 'City', name: 'Chennai' },
    provider: { '@id': abs('/#org') },
  };
}
