"""Spreadsheet XML is parsed with a parser that refuses entity declarations."""

import pytest
from defusedxml import DefusedXmlException

from ragapp.modules.ingestion.parsers import xlsx_parser


def test_entity_declarations_are_refused():
    bomb = b'<?xml version="1.0"?><!DOCTYPE a [<!ENTITY x "y">]><a>&x;</a>'
    with pytest.raises(DefusedXmlException):
        xlsx_parser.ET.fromstring(bomb)
