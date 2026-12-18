import { WrapGitError } from "./error.ts";

const FIRST_YEAR = 2005;
const LOGIN = /^[a-z\d][a-z\d_-]{0,99}$/i;

export const checkLogin = (login: string): string => {
  if (typeof login !== "string" || !LOGIN.test(login))
    throw new WrapGitError("BAD_REQUEST", `"${login}" is not a valid GitHub username.`);
  return login;
};

export const checkYear = (year: number): number => {
  if (!Number.isInteger(year) || year < FIRST_YEAR || year > new Date().getUTCFullYear())
    throw new WrapGitError("BAD_REQUEST", `${year} is not a year GitHub has data for.`);
  return year;
};

export const noUser = (login: string): WrapGitError => new WrapGitError("NOT_FOUND", `No GitHub user is called "${login}".`);
