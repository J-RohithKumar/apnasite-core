import { describe, expect, it } from "vitest";
import { mediaUrlFromBase } from "./media";

describe("mediaUrlFromBase", () => {
  it("joins an R2 key onto the public base", () => {
    expect(mediaUrlFromBase("https://media.example.com", "menu/paneer.jpg")).toBe(
      "https://media.example.com/menu/paneer.jpg",
    );
  });

  it("trims trailing slashes from the base and encodes path segments", () => {
    expect(mediaUrlFromBase("https://media.example.com///", "menu/paneer tikka.jpg")).toBe(
      "https://media.example.com/menu/paneer%20tikka.jpg",
    );
  });

  it("passes absolute URLs through unchanged", () => {
    const url = "https://images.unsplash.com/photo-1?auto=format&w=800";
    expect(mediaUrlFromBase("https://media.example.com", url)).toBe(url);
    expect(mediaUrlFromBase(undefined, url)).toBe(url);
  });

  it("returns null when the key or base is missing", () => {
    expect(mediaUrlFromBase(undefined, "menu/paneer.jpg")).toBeNull();
    expect(mediaUrlFromBase("https://media.example.com", null)).toBeNull();
    expect(mediaUrlFromBase(undefined, null)).toBeNull();
  });
});
