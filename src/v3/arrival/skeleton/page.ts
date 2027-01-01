/** The V3 page an address opens, as a path: no query, no trailing slash, and a legacy link /123 as its service. */
export function arrivalPage(address: string): string {
  return address.split(/[?#]/)[0].replace(/(.)\/+$/, '$1').replace(/^\/(?=\d+$)/, '/services/');
}

/** Whether the address opens a V3 page. The consent page has no shell to show early. */
export function isV3Page(address: string): boolean {
  return /^\/(?:|roster|runsheet|offline|songs|services(?:\/.+)?)$/.test(arrivalPage(address));
}
