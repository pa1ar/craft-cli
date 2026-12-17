import { describe, expect, test } from "bun:test";
import { assertDocumentRoots, checkDocumentRoots } from "../../src/cli/doc-roots.ts";

const DOC = "A03A0EDF-15D8-4191-AE6E-AE3A4D318C47";
const SUB = "614cb384-c343-ff05-ad51-a4e238d6c49f";
const NEW = "79df5f38-9079-a560-30b1-e7a309bd4a1f";

describe("checkDocumentRoots", () => {
  test("local store maps roots and subpages without calling the API", async () => {
    let apiCalls = 0;
    const checks = await checkDocumentRoots([DOC.toLowerCase(), SUB], {
      localRootOf: async () => DOC,
      apiRootIds: async () => { apiCalls++; return []; },
    });
    expect(checks).toEqual([
      { id: DOC.toLowerCase(), kind: "root" },
      { id: SUB, kind: "inside", root: DOC },
    ]);
    expect(apiCalls).toBe(0);
  });

  test("ids the local store does not know fall back to the API listing once", async () => {
    let apiCalls = 0;
    const checks = await checkDocumentRoots([NEW, SUB], {
      localRootOf: async () => null,
      apiRootIds: async () => { apiCalls++; return [NEW.toUpperCase()]; },
    });
    expect(checks).toEqual([{ id: NEW, kind: "root" }, { id: SUB, kind: "unknown" }]);
    expect(apiCalls).toBe(1);
  });

  test("works without a local store", async () => {
    const checks = await checkDocumentRoots([DOC], { apiRootIds: async () => [DOC] });
    expect(checks).toEqual([{ id: DOC, kind: "root" }]);
  });
});

describe("assertDocumentRoots", () => {
  test("passes when every id is a root", () => {
    expect(() => assertDocumentRoots([{ id: DOC, kind: "root" }], "trash", "craft blocks rm <id>")).not.toThrow();
  });

  test("refuses a subpage and points to blocks rm", () => {
    expect(() =>
      assertDocumentRoots([{ id: DOC, kind: "root" }, { id: SUB, kind: "inside", root: DOC }], "trash", "craft blocks rm <id>"),
    ).toThrow(/refusing to trash[\s\S]*614cb384.*inside document A03A0EDF[\s\S]*craft blocks rm/);
  });

  test("names the move command for docs mv", () => {
    expect(() =>
      assertDocumentRoots([{ id: SUB, kind: "inside", root: DOC }], "move", "craft blocks mv <id> --to <page>"),
    ).toThrow(/refusing to move[\s\S]*craft blocks mv <id> --to <page>/);
  });

  test("refuses unknown ids", () => {
    expect(() => assertDocumentRoots([{ id: SUB, kind: "unknown" }], "trash", "craft blocks rm <id>")).toThrow(/not a document root/);
  });
});
