#!/usr/bin/env python3
"""Finds a node in a `uiautomator dump` and prints the centre of its bounds as `x y`.

    ui.py <dump.xml> <attribute> <regex>      # attribute: text, content-desc or resource-id

Exits 1 when no node's attribute fully matches the regex.
"""
import re
import sys
import xml.etree.ElementTree as ET

path, attr, pattern = sys.argv[1], sys.argv[2], re.compile(sys.argv[3])
for node in ET.parse(path).iter("node"):
    if pattern.fullmatch(node.get(attr, "")):
        x1, y1, x2, y2 = map(int, re.findall(r"\d+", node.get("bounds", "")))
        print((x1 + x2) // 2, (y1 + y2) // 2)
        sys.exit(0)
sys.exit(1)
