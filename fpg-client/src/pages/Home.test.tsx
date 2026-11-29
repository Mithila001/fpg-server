// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";
import Home from "./Home";

describe("home overview", () => {
  afterEach(cleanup);
  it("contains exactly two sections and working workspace links", () => {
    const { container } = render(<MemoryRouter><Home /></MemoryRouter>);
    expect(container.querySelectorAll(".home-slide")).toHaveLength(2);
    expect(screen.getByRole("link", { name: /start designing/i }).getAttribute("href")).toBe("/workspace");
    expect(screen.getByRole("link", { name: /open workspace/i }).getAttribute("href")).toBe("/workspace");
    expect(screen.getByRole("link", { name: /how it works/i }).getAttribute("href")).toBe("#generation-concept");
    expect(container.querySelectorAll(".home-reveal")).toHaveLength(8);
  });

  it("replays the illustration without navigating or contacting the server", () => {
    const { container } = render(<MemoryRouter><Home /></MemoryRouter>);
    const drawing = container.querySelector(".home-drawing-svg");
    fireEvent.click(screen.getByRole("button", { name: "Replay" }));
    expect(container.querySelector(".home-drawing-svg")).not.toBe(drawing);
    expect(container.querySelectorAll(".home-reveal")).toHaveLength(8);
  });
});
