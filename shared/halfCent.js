// Two decimals, half a cent up, as by hand (t271). 4.30 and 5% are 4.515; a computer makes 451.49999999999994 cents of it and so rounded to 4.51.
// Fourteen digits keep the whole amount and drop that noise; an amount that is not exactly half a cent gives the same as before.
export const roundCents = (x) => Math.round(Number((Number(x) * 100).toPrecision(14))) / 100;
