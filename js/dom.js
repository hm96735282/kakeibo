// ページの中の決まった場所

export const $ = (s, r = document) => r.querySelector(s);
export const main = $('#main');
export const nav = $('#nav');
export const sheet = $('#sheet');
export const touch = matchMedia('(pointer:coarse)').matches;
