// <AddressFields> works with { pin, country, state, district, locality,
// city, line1, line2 }. Stored addresses use other key names; these maps
// translate between the two.

// Employee.contact.currentAddress / permanentAddress
export const EMPLOYEE_ADDRESS_KEYS = Object.freeze({
  pin: "pincode",
  country: "country",
  state: "state",
  district: "district",
  locality: "locality",
  city: "city",
  line1: "addressLine",
  line2: "addressLine2",
});

// Location.address (and the flat Locations form)
export const LOCATION_ADDRESS_KEYS = Object.freeze({
  pin: "postalCode",
  country: "country",
  state: "state",
  district: "district",
  locality: "locality",
  city: "city",
  line1: "addressLine1",
  line2: "addressLine2",
});

// Stored address -> AddressFields value.
export const toAddressValue = (source, keys) =>
  Object.fromEntries(Object.entries(keys).map(([field, key]) => [field, source?.[key] ?? ""]));

// AddressFields field name -> stored key.
export const storedKey = (field, keys) => keys[field] || field;
