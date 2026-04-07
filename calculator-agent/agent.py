"""
Minimal calculator agent: reads text, picks a tool, runs it.

This version uses simple pattern matching (no LLM). Same structure you'd use
with an LLM later: parse intent → call a tool → return the result.
"""

import re

from calculator import TOOLS


def parse_and_run(text: str) -> str:
    """
    Understand phrases like:
      - 5 plus 3, 10 + 2
      - 8 minus 2, 8 - 2
      - 4 times 7, 4 * 7
      - 9 divided by 3, 9 / 3
    """
    t = text.lower().strip()

    patterns = [
        (r"(-?\d+(?:\.\d+)?)\s*\+\s*(-?\d+(?:\.\d+)?)", "add"),
        (r"(-?\d+(?:\.\d+)?)\s*minus\s*(-?\d+(?:\.\d+)?)", "subtract"),
        (r"(-?\d+(?:\.\d+)?)\s*-\s*(-?\d+(?:\.\d+)?)", "subtract"),
        (r"(-?\d+(?:\.\d+)?)\s*times\s*(-?\d+(?:\.\d+)?)", "multiply"),
        (r"(-?\d+(?:\.\d+)?)\s*\*\s*(-?\d+(?:\.\d+)?)", "multiply"),
        (r"(-?\d+(?:\.\d+)?)\s*divided\s+by\s*(-?\d+(?:\.\d+)?)", "divide"),
        (r"(-?\d+(?:\.\d+)?)\s*/\s*(-?\d+(?:\.\d+)?)", "divide"),
        (r"(-?\d+(?:\.\d+)?)\s+plus\s+(-?\d+(?:\.\d+)?)", "add"),
    ]

    for pattern, op in patterns:
        m = re.search(pattern, t)
        if m:
            a, b = float(m.group(1)), float(m.group(2))
            fn = TOOLS[op]
            try:
                result = fn(a, b)
            except ValueError as e:
                return str(e)
            return str(int(result) if result == int(result) else result)

    return (
        "I didn't understand. Try something like: 12 + 4, 10 minus 3, "
        "6 times 7, or 8 divided by 2."
    )


def main() -> None:
    print("Calculator agent (type 'quit' to exit)\n")
    while True:
        line = input("You: ").strip()
        if line.lower() in ("quit", "exit", "q"):
            print("Goodbye!")
            break
        print("Agent:", parse_and_run(line))


if __name__ == "__main__":
    main()
