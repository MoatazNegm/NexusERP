// t260: the input VAT of a bought part. Every figure that books it reads this one function: the server's VAT position, the Finance ledger, the order cards
// and the tax page. It is booked with the PO (the user, 2027-01-01): recording a supplier invoice moves nothing. `net` = the part's cost without tax in L.E.
export const inputVatOf = (net, taxPercent) => net * (taxPercent / 100);
