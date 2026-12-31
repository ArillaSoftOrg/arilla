// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { syncDraftState } from "./filter-draft.ts";

document.body.innerHTML = `<form>
  <input name="en_az" value="100" data-applied="100">
  <input name="en_cok" value="">
  <select name="sirala" data-applied="yeni">
    <option value="dusus">a</option><option value="yeni" selected>b</option>
  </select>
</form>`;

const form = document.querySelector("form") as HTMLFormElement;
const [min, max] = form.querySelectorAll("input");
const sort = form.querySelector("select") as HTMLSelectElement;
const drafts = () =>
  [...form.querySelectorAll("[data-draft]")].map((el) => el.getAttribute("name"));

describe("syncDraftState", () => {
  it("marks edited applied values as draft and clears the mark when they return", () => {
    syncDraftState(form);
    expect(drafts()).toEqual([]);

    (min as HTMLInputElement).value = "150";
    sort.value = "dusus";
    (max as HTMLInputElement).value = "900";
    syncDraftState(form);
    expect(drafts()).toEqual(["en_az", "sirala"]);

    (min as HTMLInputElement).value = "100";
    sort.value = "yeni";
    syncDraftState(form);
    expect(drafts()).toEqual([]);
  });
});
