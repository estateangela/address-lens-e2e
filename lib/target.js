// Where the tests point, and what they may do there.
//
// BASE_URL      the Address Lens to test (default: a local instance on :8080)
// OWN_INSTANCE  "1" when the tests may spend the target's provider quotas and hit its rate limit:
//               a local or CI instance. Leave it unset for the public site: there, only tests
//               that never reach GoPlus or Chainabuse run, and the rate limit is waited out.

export const BASE_URL = (process.env.BASE_URL || "http://localhost:8080").replace(/\/$/, "");
export const OWN_INSTANCE = process.env.OWN_INSTANCE === "1";

// Addresses whose right answers are known.
export const ADDR = {
  // On the OFAC SDN list. A real lookup reaches every provider.
  sanctionedTron: "TNiq9AXBp9EjUqhDhrwrfvAA8U3GUQZH81",
  // USDT on TRON with its last character changed: fails the base58check checksum, so the service
  // must refuse it without asking any provider.
  tronTypo: "TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6u",
  // USDT on Ethereum with one letter's case flipped: fails EIP-55.
  evmBadChecksum: "0xDAC17F958D2ee523a2206206994597C13D831ec7",
  evm: "0xdAC17F958D2ee523a2206206994597C13D831ec7",
};

// The statuses a provider card may have. There is deliberately no "safe".
export const STATUSES = ["flagged", "no_record", "unsupported", "not_configured", "quota_exceeded", "error"];
