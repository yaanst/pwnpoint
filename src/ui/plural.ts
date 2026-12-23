/** "1 scenario", "2 scenarios", "3 vulnerabilities". */
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
