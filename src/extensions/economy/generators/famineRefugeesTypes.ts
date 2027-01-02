/** The people of one countryside cell who beg in a town through a dearth, in population points (famineRefugees.ts). */
export interface FamineRefugees {
  originCell: number;
  burgId: number;
  children: number;
  maleAdults: number;
  femaleAdults: number;
  elders: number;
}
