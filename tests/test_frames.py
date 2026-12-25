"""Against pyproj for the Earth, scipy for rotations, and the browser module for the page."""
import json
import subprocess
import sys
from pathlib import Path

import numpy as np
import pytest
from pyproj import Transformer
from scipy.spatial.transform import Rotation

from frames import FramesDoNotFit, Pose, Site
from frames.earth import from_centred, to_centred
from frames.pose import from_compass

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "examples"))
import limits  # noqa: E402


def places(n=10_000, seed=0):
    """All over the Earth, with extra care for the poles, the date line and the equator."""
    rng = np.random.default_rng(seed)
    lat, lon = rng.uniform(-90, 90, n), rng.uniform(-180, 180, n)
    lat[: n // 10] = rng.choice([-1, 1], n // 10) * (90 - 10.0 ** rng.uniform(-9, 0, n // 10))
    lon[n // 10 : n // 5] = rng.choice([-1, 1], n // 10) * (180 - 10.0 ** rng.uniform(-9, 0, n // 10))
    lat[n // 5 : n // 4] = 10.0 ** rng.uniform(-9, 0, n // 4 - n // 5)
    lat[-4:], lon[-4:] = [90, -90, 0, 0], [0, 0, 180, 0]
    return lat, lon, rng.uniform(-5_000, 20_000, n)


def test_centred_axes_match_pyproj():
    lat, lon, height = places()
    there = Transformer.from_crs(4979, 4978, always_xy=True).transform(lon, lat, height)
    np.testing.assert_allclose(to_centred(lat, lon, height), np.column_stack(there), atol=1e-6)


def test_way_back_matches_pyproj():
    lat, lon, height = places(seed=1)
    x, y, z = Transformer.from_crs(4979, 4978, always_xy=True).transform(lon, lat, height)
    a, o, h = from_centred(np.column_stack([x, y, z]))
    np.testing.assert_allclose(h, height, atol=1e-6)
    np.testing.assert_allclose(a, lat, atol=1e-10)
    # Longitude means less and less near the poles, so compare it in metres.
    turn = (o - lon + 180) % 360 - 180
    assert np.abs(np.radians(turn) * 6.4e6 * np.cos(np.radians(lat))).max() < 1e-6


@pytest.mark.parametrize("site", [Site(52.0, 20.0, 80.0), Site(-33.0, 179.9999), Site(89.99, 45.0), Site(0, 0)])
def test_local_metres_match_pyproj(site):
    pipe = Transformer.from_pipeline(
        f"+proj=pipeline +step +proj=unitconvert +xy_in=deg +xy_out=rad +step +proj=cart +ellps=WGS84 "
        f"+step +proj=topocentric +ellps=WGS84 +lat_0={site.lat} +lon_0={site.lon} +h_0={site.height}"
    )
    rng = np.random.default_rng(3)
    enu = rng.uniform(-50_000, 50_000, (2_500, 3)) * [1, 1, 0.05]
    lat, lon, height = site.world(enu)
    np.testing.assert_allclose(np.column_stack(pipe.transform(lon, lat, height)), enu, atol=1e-5)
    np.testing.assert_allclose(site.local(lat, lon, height), enu, atol=1e-5)


def test_shortcut_touches_the_exact_way_at_the_site():
    """Half the distance, a quarter of the error, also across the date line."""
    site = Site(48.0, 179.9999)
    off = []
    for metres in (2_000, 1_000):
        lat, lon, _ = site.world([metres, metres, 0])
        off.append(np.linalg.norm(site.shortcut(lat, lon) - site.local(lat, lon, 0.0)[:2]))
    assert off[0] / off[1] == pytest.approx(4, abs=0.05) and off[1] < 0.5


def random_pose(rng, parent, child):
    q = Rotation.random(rng=rng).as_quat()
    return Pose.quaternion(parent, child, rng.uniform(-5, 5, 3), x=q[0], y=q[1], z=q[2], w=q[3]), Rotation.from_quat(q)


def test_space_poses_match_scipy():
    rng = np.random.default_rng(4)
    for _ in range(200):
        (a, ra), (b, rb) = random_pose(rng, "world", "robot"), random_pose(rng, "robot", "sensor")
        p = rng.uniform(-9, 9, (7, 3))
        both = a @ b
        np.testing.assert_allclose(both.turn, (ra * rb).as_matrix(), atol=1e-12)
        np.testing.assert_allclose(both(p), ra.apply(rb.apply(p) + b.shift) + a.shift, atol=1e-12)
        np.testing.assert_allclose(both.inverse()(both(p)), p, atol=1e-12)
        assert (both.parent, both.child, both.inverse().parent) == ("world", "sensor", "sensor")
        r, q, y = rng.uniform(-3, 3, 3)
        np.testing.assert_allclose(
            Pose.tilted("a", "b", roll=r, pitch=q, yaw=y).turn, Rotation.from_euler("xyz", [r, q, y]).as_matrix(), atol=1e-12
        )


def test_flat_poses_match_the_same_poses_in_space():
    rng = np.random.default_rng(5)
    for _ in range(100):
        x, y, a, u, v, b = rng.uniform(-3, 3, 6)
        flat = Pose.flat("w", "r", x, y, a) @ Pose.flat("r", "s", u, v, b)
        space = Pose.tilted("w", "r", (x, y, 0), yaw=a) @ Pose.tilted("r", "s", (u, v, 0), yaw=b)
        np.testing.assert_allclose(flat.shift, space.shift[:2], atol=1e-12)
        assert np.angle(np.exp(1j * (flat.heading - space.heading))) == pytest.approx(0, abs=1e-12)


def test_frames_that_do_not_fit_say_so():
    world_robot, world_box = Pose.flat("world", "robot", 1, 2, 0.3), Pose.flat("world", "box", 4, 4)
    robot_sensor = Pose.flat("robot", "sensor", 0.5)
    assert repr(world_robot @ robot_sensor).startswith("world <- sensor")
    assert (world_robot.inverse() @ world_box).parent == "robot"
    with pytest.raises(FramesDoNotFit, match="fit in the other order"):
        robot_sensor @ world_robot
    with pytest.raises(FramesDoNotFit, match="inverse"):
        world_robot @ Pose.flat("sensor", "robot")
    with pytest.raises(FramesDoNotFit, match="flat"):
        world_robot @ Pose.tilted("robot", "sensor")
    with pytest.raises(ValueError, match="length 1"):
        Pose.quaternion("a", "b", w=1, x=1, y=0, z=0)


def test_compass():
    np.testing.assert_allclose(np.degrees(from_compass([0, 90, 180, 270, 45])), [90, 0, -90, -180, 45], atol=1e-12)


def test_straightening_finds_the_nearest_rotation():
    true = Rotation.from_rotvec([0.3, -0.2, 1.0]).as_matrix()
    bent = Pose("a", "b", true + np.random.default_rng(6).normal(0, 1e-3, (3, 3)), np.zeros(3)).straightened()
    np.testing.assert_allclose(bent.turn @ bent.turn.T, np.eye(3), atol=1e-12)
    assert np.linalg.norm(bent.turn - true) < 4e-3


def test_browser_module_gives_the_same_answers():
    rng = np.random.default_rng(7)
    cases = rng.uniform(-3, 3, (300, 8)).tolist()
    script = (
        "import('./playground/frames.js').then(({ toParent, chain, inverse }) => {"
        "const cases = JSON.parse(require('fs').readFileSync(0));"
        "console.log(JSON.stringify(cases.map(([x, y, a, u, v, b, p, q]) => {"
        "const both = chain({ x, y, a }, { x: u, y: v, a: b }); const back = inverse(both);"
        "return [...toParent(both, [p, q]), ...toParent(back, [p, q]), both.x, both.y, both.a]; }))) })"
    )
    answers = json.loads(subprocess.run(["node", "-e", script], input=json.dumps(cases), cwd=ROOT, check=True, capture_output=True, text=True).stdout)
    for (x, y, a, u, v, b, p, q), there in zip(cases, answers):
        both = Pose.flat("w", "r", x, y, a) @ Pose.flat("r", "s", u, v, b)
        here = [*both([p, q]), *both.inverse()([p, q]), *both.shift, both.heading]
        np.testing.assert_allclose(there, here, atol=1e-9)


def test_puzzles_have_one_answer():
    subprocess.run(["node", "--test", "tests/puzzles.test.mjs"], cwd=ROOT, check=True, capture_output=True)


def test_readme_shows_exactly_what_the_script_prints():
    saved = json.loads(limits.SAVED.read_text())
    assert limits.block(limits.README.read_text(encoding="utf-8")) == limits.render(saved)
