#!/usr/bin/env python3
"""Finds a node in a `uiautomator dump` and prints the centre of its bounds as `x y`.

    ui.py <dump.xml> <attribute> <regex>                       # the first node that matches
    ui.py <dump.xml> <attribute> <regex> <attr2> <regex2>      # the node matching attr2 nearest
                                                               # in height to the first match

attribute: text, content-desc or resource-id. Exits 1 when nothing fully matches.
"""
import re
import sys
import xml.etree.ElementTree as ET


def centre(node):
    x1, y1, x2, y2 = map(int, re.findall(r"\d+", node.get("bounds", "")))
    return (x1 + x2) // 2, (y1 + y2) // 2


nodes = list(ET.parse(sys.argv[1]).iter("node"))
matches = lambda attr, pattern: [n for n in nodes if re.fullmatch(pattern, n.get(attr, ""))]

anchor = matches(sys.argv[2], sys.argv[3])
if not anchor:
    sys.exit(1)
found = anchor[0]
if len(sys.argv) > 5:
    _, ay = centre(found)
    near = matches(sys.argv[4], sys.argv[5])
    if not near:
        sys.exit(1)
    found = min(near, key=lambda n: abs(centre(n)[1] - ay))
print(*centre(found))
