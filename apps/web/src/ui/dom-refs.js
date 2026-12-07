export const dom = Object.fromEntries(
  [...document.querySelectorAll("[id]")].map((element) => [element.id, element])
);
