"""Latitude and longitude to metres east, north and up of a site, and back.

GPS places are given on WGS-84, a ball squashed by about 0.3% from pole to pole. The exact way
goes through straight axes with their origin at the centre of the Earth. The shortcut
multiplies degrees by metres per degree, which is fine near the site and wrong far from it.
Angles are in degrees, lengths in metres, and everything takes arrays.
"""
from __future__ import annotations

from dataclasses import dataclass

import numpy as np

EQUATOR = 6378137.0  # radius at the equator
SQUASH = 1 / 298.257223563
OVAL = SQUASH * (2 - SQUASH)  # eccentricity squared


def _across(lat):
    """Distance from the surface to the Earth's axis, straight down along the plumb line."""
    return EQUATOR / np.sqrt(1 - OVAL * np.sin(lat) ** 2)


def to_centred(lat, lon, height=0.0):
    """x towards (0°, 0°), y towards (0°, 90° east), z towards the north pole."""
    lat, lon, height = np.broadcast_arrays(np.radians(lat), np.radians(lon), np.asarray(height, float))
    n = _across(lat)
    flat = (n + height) * np.cos(lat)
    return np.stack([flat * np.cos(lon), flat * np.sin(lon), (n * (1 - OVAL) + height) * np.sin(lat)], axis=-1)


def from_centred(xyz):
    """Latitude, longitude and height. Good from the deep sea to the satellites."""
    x, y, z = np.moveaxis(np.asarray(xyz, float), -1, 0)
    flat = np.hypot(x, y)
    # Bowring's idea: work on a helper circle, where the squash turns into a small correction.
    helper = np.arctan2(z, flat * (1 - SQUASH))
    polar = EQUATOR * (1 - SQUASH)
    for _ in range(3):
        lat = np.arctan2(
            z + OVAL / (1 - OVAL) * polar * np.sin(helper) ** 3, flat - OVAL * EQUATOR * np.cos(helper) ** 3
        )
        helper = np.arctan2((1 - SQUASH) * np.sin(lat), np.cos(lat))
    # Written so that neither the pole nor the equator divides by zero.
    height = flat * np.cos(lat) + z * np.sin(lat) - EQUATOR * np.sqrt(1 - OVAL * np.sin(lat) ** 2)
    return np.degrees(lat), np.degrees(np.arctan2(y, x)), height


@dataclass(frozen=True)
class Site:
    """The place that local metres are counted from."""

    lat: float
    lon: float
    height: float = 0.0

    def _axes(self):
        """East, north and up here, as rows, in centred coordinates."""
        a, o = np.radians(self.lat), np.radians(self.lon)
        return np.array([
            [-np.sin(o), np.cos(o), 0],
            [-np.sin(a) * np.cos(o), -np.sin(a) * np.sin(o), np.cos(a)],
            [np.cos(a) * np.cos(o), np.cos(a) * np.sin(o), np.sin(a)],
        ])

    def local(self, lat, lon, height=0.0):
        """Metres east, north and up of the site. Exact."""
        there = to_centred(lat, lon, height) - to_centred(self.lat, self.lon, self.height)
        return there @ self._axes().T

    def world(self, enu):
        """Latitude, longitude and height of a point given in local metres. Exact."""
        return from_centred(np.asarray(enu, float) @ self._axes() + to_centred(self.lat, self.lon, self.height))

    def metres_per_degree(self):
        """Along north and along east, at the site."""
        a = np.radians(self.lat)
        n = _across(a)
        north = n * (1 - OVAL) / (1 - OVAL * np.sin(a) ** 2) + self.height
        return np.radians(north), np.radians((n + self.height) * np.cos(a))

    def shortcut(self, lat, lon):
        """Metres east and north, by multiplying. Only for places near the site."""
        north, east = self.metres_per_degree()
        turn = (np.asarray(lon) - self.lon + 180) % 360 - 180  # the date line is not a wall
        return np.stack(np.broadcast_arrays(turn * east, (np.asarray(lat) - self.lat) * north), axis=-1)
