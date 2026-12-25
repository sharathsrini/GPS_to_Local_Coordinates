"""Where one frame sits in another. A pose knows both names and refuses to be mixed up.

`Pose(parent, child, turn, shift)` turns a point measured in `child` into the same point
measured in `parent`. Read `world_robot @ robot_sensor` as world <- robot <- sensor: the inner
names have to match, and the result is world <- sensor. The same class does 2D and 3D.

x points ahead, y left, z up. Angles are in radians and turn anticlockwise.
"""
from __future__ import annotations

from dataclasses import dataclass

import numpy as np


class FramesDoNotFit(ValueError):
    pass


@dataclass(frozen=True, eq=False)
class Pose:
    parent: str
    child: str
    turn: np.ndarray  # rotation matrix, 2x2 or 3x3
    shift: np.ndarray  # where the child's origin is, seen from the parent

    @classmethod
    def flat(cls, parent, child, x=0.0, y=0.0, heading=0.0):
        """In the plane. `heading` is measured from the parent's x axis, anticlockwise."""
        c, s = np.cos(heading), np.sin(heading)
        return cls(parent, child, np.array([[c, -s], [s, c]]), np.array([x, y], float))

    @classmethod
    def tilted(cls, parent, child, shift=(0, 0, 0), roll=0.0, pitch=0.0, yaw=0.0):
        """In space. Turns about x by roll, then about the parent's y by pitch, then its z by yaw."""
        (cr, cp, cy), (sr, sp, sy) = np.cos([roll, pitch, yaw]), np.sin([roll, pitch, yaw])
        turn = np.array([
            [cy * cp, cy * sp * sr - sy * cr, cy * sp * cr + sy * sr],
            [sy * cp, sy * sp * sr + cy * cr, sy * sp * cr - cy * sr],
            [-sp, cp * sr, cp * cr],
        ])
        return cls(parent, child, turn, np.asarray(shift, float))

    @classmethod
    def quaternion(cls, parent, child, shift=(0, 0, 0), *, w, x, y, z):
        """The four parts must be named, because half the world writes w first and half writes it last."""
        q = np.array([w, x, y, z], float)
        size = np.linalg.norm(q)
        if not np.isclose(size, 1, atol=1e-3):
            raise ValueError(f"a rotation needs a quaternion of length 1, and this one is {size:.3f}")
        w, v = q[0] / size, q[1:] / size
        cross = np.array([[0, -v[2], v[1]], [v[2], 0, -v[0]], [-v[1], v[0], 0]])
        return cls(parent, child, np.eye(3) + 2 * w * cross + 2 * cross @ cross, np.asarray(shift, float))

    def __matmul__(self, other):
        if not isinstance(other, Pose):
            return NotImplemented
        if self.child != other.parent:
            hint = ""
            if self.child == other.child:
                hint = f" Did you mean {other.parent} <- {other.child} the other way round? Use .inverse()."
            elif self.parent == other.child:
                hint = " They fit in the other order."
            raise FramesDoNotFit(
                f"{self.parent} <- {self.child} cannot be followed by {other.parent} <- {other.child}.{hint}"
            )
        if len(self.shift) != len(other.shift):
            raise FramesDoNotFit("one of these poses is flat and the other is not")
        return Pose(self.parent, other.child, self.turn @ other.turn, self.turn @ other.shift + self.shift)

    def inverse(self):
        return Pose(self.child, self.parent, self.turn.T, -self.turn.T @ self.shift)

    def __call__(self, points):
        """Points measured in the child, one per row, as the parent measures them."""
        return np.asarray(points, float) @ self.turn.T + self.shift

    @property
    def heading(self):
        """The direction of the child's x axis in the parent's flat plane."""
        return float(np.arctan2(self.turn[1, 0], self.turn[0, 0]))

    def straightened(self):
        """The nearest true rotation. Use it now and then on a pose built from thousands of others."""
        u, _, v = np.linalg.svd(self.turn)
        return Pose(self.parent, self.child, u @ v, self.shift)

    def __repr__(self):
        where = ", ".join(f"{v:.3f}" for v in self.shift)
        return f"{self.parent} <- {self.child} at ({where}), heading {np.degrees(self.heading):.1f}°"


def from_compass(degrees):
    """A compass bearing (0 is north, clockwise) as a heading (0 is east, anticlockwise)."""
    return np.radians((90 - np.asarray(degrees, float) + 180) % 360 - 180)
