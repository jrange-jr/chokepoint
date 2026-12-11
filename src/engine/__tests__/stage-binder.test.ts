import { describe, expect, it } from "vitest";
import {
  countEnabledStageBinderSections,
  createDefaultStageBinderConfig,
  DEFAULT_STAGE_BINDER_CONFIG,
  isDefaultStageBinderConfig,
  loadStageBinderConfig,
  normalizeStageBinderConfig,
  saveStageBinderConfig,
  STAGE_BINDER_SECTIONS,
  STAGE_BINDER_STORAGE_KEY,
  toggleStageBinderSection,
} from "../stage-binder";

describe("Stage Binder Customizer Configuration Helper", () => {
  it("exposes all 6 coach sections with 5 default-checked and Core Items & Player GD@14 optional", () => {
    expect(STAGE_BINDER_SECTIONS).toHaveLength(6);
    const defaults = createDefaultStageBinderConfig();
    expect(defaults).toEqual({
      draftBoard: true,
      primaryCall: true,
      burnedLedger: true,
      earlyRiftMacro: true,
      enemyTendencies: true,
      coreItemsGd14: false,
    });
    expect(isDefaultStageBinderConfig(defaults)).toBe(true);
    expect(countEnabledStageBinderSections(defaults)).toBe(5);
  });

  it("toggles individual sections immutably and resets cleanly to defaults", () => {
    const start = createDefaultStageBinderConfig();
    const withCoreItems = toggleStageBinderSection(start, "coreItemsGd14");
    expect(start.coreItemsGd14).toBe(false);
    expect(withCoreItems.coreItemsGd14).toBe(true);
    expect(countEnabledStageBinderSections(withCoreItems)).toBe(6);
    expect(isDefaultStageBinderConfig(withCoreItems)).toBe(false);

    const withoutBurned = toggleStageBinderSection(withCoreItems, "burnedLedger");
    expect(withoutBurned.burnedLedger).toBe(false);
    expect(countEnabledStageBinderSections(withoutBurned)).toBe(5);

    const reset = createDefaultStageBinderConfig();
    expect(reset).toEqual(DEFAULT_STAGE_BINDER_CONFIG);
    expect(isDefaultStageBinderConfig(reset)).toBe(true);
  });

  it("persists and reloads section toggles from storage and fails closed on corrupted JSON", () => {
    const store = new Map<string, string>();
    const mockStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
    };

    const custom = toggleStageBinderSection(
      toggleStageBinderSection(createDefaultStageBinderConfig(), "coreItemsGd14"),
      "draftBoard"
    );
    saveStageBinderConfig(custom, mockStorage);
    expect(store.has(STAGE_BINDER_STORAGE_KEY)).toBe(true);

    const loaded = loadStageBinderConfig(mockStorage);
    expect(loaded.coreItemsGd14).toBe(true);
    expect(loaded.draftBoard).toBe(false);
    expect(loaded.primaryCall).toBe(true);

    // Malformed / corrupted storage values fail closed to safe defaults
    store.set(STAGE_BINDER_STORAGE_KEY, "{broken-json");
    expect(loadStageBinderConfig(mockStorage)).toEqual(DEFAULT_STAGE_BINDER_CONFIG);

    expect(
      normalizeStageBinderConfig({
        draftBoard: "not-a-boolean",
        coreItemsGd14: true,
        unknownKey: 123,
      })
    ).toEqual({
      ...DEFAULT_STAGE_BINDER_CONFIG,
      coreItemsGd14: true,
    });
    expect(normalizeStageBinderConfig(null)).toEqual(DEFAULT_STAGE_BINDER_CONFIG);
    expect(normalizeStageBinderConfig([1, 2, 3])).toEqual(DEFAULT_STAGE_BINDER_CONFIG);
  });
});
