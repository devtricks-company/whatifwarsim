import type { SideId } from "@whatifsim/sim";
import { INVENTORIES } from "./inventory";
import type { SideSetup } from "./types";

export interface Country {
  /** ISO 3166-1 alpha-3 code (Kosovo, which has none, uses XKX, as the EU and IMF do). */
  code: string;
  /** Common English short name. */
  name: string;
}

/**
 * The countries a side can be: the 193 UN member states, the two UN observer
 * states (the Holy See and Palestine), Kosovo and Taiwan. Listing a country
 * here says nothing about its status; it only lets it field forces.
 */
const RAW: readonly (readonly [string, string])[] = [
  ["AFG", "Afghanistan"],
  ["ALB", "Albania"],
  ["DZA", "Algeria"],
  ["AND", "Andorra"],
  ["AGO", "Angola"],
  ["ATG", "Antigua and Barbuda"],
  ["ARG", "Argentina"],
  ["ARM", "Armenia"],
  ["AUS", "Australia"],
  ["AUT", "Austria"],
  ["AZE", "Azerbaijan"],
  ["BHS", "Bahamas"],
  ["BHR", "Bahrain"],
  ["BGD", "Bangladesh"],
  ["BRB", "Barbados"],
  ["BLR", "Belarus"],
  ["BEL", "Belgium"],
  ["BLZ", "Belize"],
  ["BEN", "Benin"],
  ["BTN", "Bhutan"],
  ["BOL", "Bolivia"],
  ["BIH", "Bosnia and Herzegovina"],
  ["BWA", "Botswana"],
  ["BRA", "Brazil"],
  ["BRN", "Brunei"],
  ["BGR", "Bulgaria"],
  ["BFA", "Burkina Faso"],
  ["BDI", "Burundi"],
  ["CPV", "Cabo Verde"],
  ["KHM", "Cambodia"],
  ["CMR", "Cameroon"],
  ["CAN", "Canada"],
  ["CAF", "Central African Republic"],
  ["TCD", "Chad"],
  ["CHL", "Chile"],
  ["CHN", "China"],
  ["COL", "Colombia"],
  ["COM", "Comoros"],
  ["COG", "Republic of the Congo"],
  ["COD", "Democratic Republic of the Congo"],
  ["CRI", "Costa Rica"],
  ["CIV", "Côte d'Ivoire"],
  ["HRV", "Croatia"],
  ["CUB", "Cuba"],
  ["CYP", "Cyprus"],
  ["CZE", "Czechia"],
  ["DNK", "Denmark"],
  ["DJI", "Djibouti"],
  ["DMA", "Dominica"],
  ["DOM", "Dominican Republic"],
  ["ECU", "Ecuador"],
  ["EGY", "Egypt"],
  ["SLV", "El Salvador"],
  ["GNQ", "Equatorial Guinea"],
  ["ERI", "Eritrea"],
  ["EST", "Estonia"],
  ["SWZ", "Eswatini"],
  ["ETH", "Ethiopia"],
  ["FJI", "Fiji"],
  ["FIN", "Finland"],
  ["FRA", "France"],
  ["GAB", "Gabon"],
  ["GMB", "Gambia"],
  ["GEO", "Georgia"],
  ["DEU", "Germany"],
  ["GHA", "Ghana"],
  ["GRC", "Greece"],
  ["GRD", "Grenada"],
  ["GTM", "Guatemala"],
  ["GIN", "Guinea"],
  ["GNB", "Guinea-Bissau"],
  ["GUY", "Guyana"],
  ["HTI", "Haiti"],
  ["VAT", "Holy See"],
  ["HND", "Honduras"],
  ["HUN", "Hungary"],
  ["ISL", "Iceland"],
  ["IND", "India"],
  ["IDN", "Indonesia"],
  ["IRN", "Iran"],
  ["IRQ", "Iraq"],
  ["IRL", "Ireland"],
  ["ISR", "Israel"],
  ["ITA", "Italy"],
  ["JAM", "Jamaica"],
  ["JPN", "Japan"],
  ["JOR", "Jordan"],
  ["KAZ", "Kazakhstan"],
  ["KEN", "Kenya"],
  ["KIR", "Kiribati"],
  ["XKX", "Kosovo"],
  ["KWT", "Kuwait"],
  ["KGZ", "Kyrgyzstan"],
  ["LAO", "Laos"],
  ["LVA", "Latvia"],
  ["LBN", "Lebanon"],
  ["LSO", "Lesotho"],
  ["LBR", "Liberia"],
  ["LBY", "Libya"],
  ["LIE", "Liechtenstein"],
  ["LTU", "Lithuania"],
  ["LUX", "Luxembourg"],
  ["MDG", "Madagascar"],
  ["MWI", "Malawi"],
  ["MYS", "Malaysia"],
  ["MDV", "Maldives"],
  ["MLI", "Mali"],
  ["MLT", "Malta"],
  ["MHL", "Marshall Islands"],
  ["MRT", "Mauritania"],
  ["MUS", "Mauritius"],
  ["MEX", "Mexico"],
  ["FSM", "Micronesia"],
  ["MDA", "Moldova"],
  ["MCO", "Monaco"],
  ["MNG", "Mongolia"],
  ["MNE", "Montenegro"],
  ["MAR", "Morocco"],
  ["MOZ", "Mozambique"],
  ["MMR", "Myanmar"],
  ["NAM", "Namibia"],
  ["NRU", "Nauru"],
  ["NPL", "Nepal"],
  ["NLD", "Netherlands"],
  ["NZL", "New Zealand"],
  ["NIC", "Nicaragua"],
  ["NER", "Niger"],
  ["NGA", "Nigeria"],
  ["PRK", "North Korea"],
  ["MKD", "North Macedonia"],
  ["NOR", "Norway"],
  ["OMN", "Oman"],
  ["PAK", "Pakistan"],
  ["PLW", "Palau"],
  ["PSE", "Palestine"],
  ["PAN", "Panama"],
  ["PNG", "Papua New Guinea"],
  ["PRY", "Paraguay"],
  ["PER", "Peru"],
  ["PHL", "Philippines"],
  ["POL", "Poland"],
  ["PRT", "Portugal"],
  ["QAT", "Qatar"],
  ["ROU", "Romania"],
  ["RUS", "Russia"],
  ["RWA", "Rwanda"],
  ["KNA", "Saint Kitts and Nevis"],
  ["LCA", "Saint Lucia"],
  ["VCT", "Saint Vincent and the Grenadines"],
  ["WSM", "Samoa"],
  ["SMR", "San Marino"],
  ["STP", "São Tomé and Príncipe"],
  ["SAU", "Saudi Arabia"],
  ["SEN", "Senegal"],
  ["SRB", "Serbia"],
  ["SYC", "Seychelles"],
  ["SLE", "Sierra Leone"],
  ["SGP", "Singapore"],
  ["SVK", "Slovakia"],
  ["SVN", "Slovenia"],
  ["SLB", "Solomon Islands"],
  ["SOM", "Somalia"],
  ["ZAF", "South Africa"],
  ["KOR", "South Korea"],
  ["SSD", "South Sudan"],
  ["ESP", "Spain"],
  ["LKA", "Sri Lanka"],
  ["SDN", "Sudan"],
  ["SUR", "Suriname"],
  ["SWE", "Sweden"],
  ["CHE", "Switzerland"],
  ["SYR", "Syria"],
  ["TWN", "Taiwan"],
  ["TJK", "Tajikistan"],
  ["TZA", "Tanzania"],
  ["THA", "Thailand"],
  ["TLS", "Timor-Leste"],
  ["TGO", "Togo"],
  ["TON", "Tonga"],
  ["TTO", "Trinidad and Tobago"],
  ["TUN", "Tunisia"],
  ["TUR", "Türkiye"],
  ["TKM", "Turkmenistan"],
  ["TUV", "Tuvalu"],
  ["UGA", "Uganda"],
  ["UKR", "Ukraine"],
  ["ARE", "United Arab Emirates"],
  ["GBR", "United Kingdom"],
  ["USA", "United States"],
  ["URY", "Uruguay"],
  ["UZB", "Uzbekistan"],
  ["VUT", "Vanuatu"],
  ["VEN", "Venezuela"],
  ["VNM", "Vietnam"],
  ["YEM", "Yemen"],
  ["ZMB", "Zambia"],
  ["ZWE", "Zimbabwe"],
];

/** Every country a side can be, by name. */
export const COUNTRIES: readonly Country[] = RAW.map(([code, name]) => ({ code, name })).sort((a, b) => a.name.localeCompare(b.name, "en"));

/** Made-up countries with sample inventories (packages/data/countries), to try out forces with; their codes are in ISO's user-assigned range. */
export const SAMPLE_COUNTRIES: readonly Country[] = INVENTORIES.filter((i) => i.generic === true).map((i) => ({ code: i.country, name: i.name }));

/** Real countries with an inventory from public sources (packages/data/countries), by name. */
export const COUNTRIES_WITH_DATA: readonly Country[] = INVENTORIES.filter((i) => i.generic !== true)
  .map((i) => ({ code: i.country, name: i.name }))
  .sort((a, b) => a.name.localeCompare(b.name, "en"));

const WITH_DATA = new Set(COUNTRIES_WITH_DATA.map((c) => c.code));

/** Real countries with no inventory data yet, by name. */
export const COUNTRIES_WITHOUT_DATA: readonly Country[] = COUNTRIES.filter((c) => !WITH_DATA.has(c.code));

const BY_CODE = new Map([...COUNTRIES, ...SAMPLE_COUNTRIES].map((c) => [c.code, c]));

/** The country with this code (a real or a sample one), or undefined if it is not one a side can be. */
export function country(code: string): Country | undefined {
  return BY_CODE.get(code);
}

/** The country's name; the code itself if it is not in the list. */
export function countryName(code: string): string {
  return BY_CODE.get(code)?.name ?? code;
}

export const SIDE_ROLE: Record<SideId, string> = { attacker: "Attacker", defender: "Defender" };

/** "Attacker (Greece)", or just "Attacker" for a side with no country. */
export function sideLabel(side: SideId, setup: Pick<SideSetup, "country"> | undefined): string {
  return setup?.country ? `${SIDE_ROLE[side]} (${countryName(setup.country)})` : SIDE_ROLE[side];
}
