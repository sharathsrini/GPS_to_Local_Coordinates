<p align="center"><a href="https://sharathsrini.github.io/frames/"><img src="docs/frames.gif" width="100%" alt="A robot turns beside a box while the box's position is shown in world, robot and sensor numbers. Then the software misplaces the box, and the visitor picks which mistake did it"></a></p>

**[Whose left is it?](https://sharathsrini.github.io/frames/)** The box is on the robot's left. Its sensor, turned on its bracket, says right. Both are correct, and steering by the wrong one hits the box. Drag things around, find a hidden box from its numbers, then guess which classic mistake moved it.

<p><a href="https://github.com/sharathsrini/GPS_to_Local_Coordinates/actions/workflows/test.yml"><img src="https://github.com/sharathsrini/GPS_to_Local_Coordinates/actions/workflows/test.yml/badge.svg" alt="Tests"></a></p>

This repo is the page and `frames`, a small Python package for the same job: GPS to local metres, and poses that know which frames they join. It needs only numpy.

```bash
pip install git+https://github.com/sharathsrini/GPS_to_Local_Coordinates.git
```

```python
from math import radians
from frames import Pose, Site

yard = Site(lat=52.0, lon=20.0)                        # an invented site
east, north, up = yard.local(52.0003, 20.0004)         # metres
lat, lon, height = yard.world([25.0, 40.0, 0.0])       # and back

world_robot = Pose.flat("world", "robot", east, north, heading=radians(30))
robot_sensor = Pose.flat("robot", "sensor", x=0.6, heading=radians(-40))

world_sensor = world_robot @ robot_sensor              # world <- robot <- sensor
world_sensor([3.4, 3.8])                               # where the sensor's reading is in the world

robot_sensor @ world_robot
# FramesDoNotFit: robot <- sensor cannot be followed by world <- robot. They fit in the other order.
```

The names are the point. A swapped transform usually gives numbers that look fine until something is hit. Here it gives an error.

## Where it breaks

Everything in this section comes from [`examples/limits.py`](examples/limits.py). A test fails if the two disagree.

<!-- limits:begin -->
Each cell is 200 random cases with fixed seeds: the median, then the 10th to 90th percentile in brackets.

**The metres-per-degree shortcut**, against the exact way, by distance from the site:

| Latitude | 10 m | 100 m | 1 km | 10 km | 100 km |
|--:|--:|--:|--:|--:|--:|
| 0° | 0.7 nm (0.15 nm–1.6 nm) | 4.9 nm (3.9 nm–6.6 nm) | 5.1 µm (4.2 µm–6 µm) | 5.1 mm (4.2 mm–6 mm) | 5.1 m (4.2 m–6 m) |
| 30° | 4.7 µm (1.4 µm–5.2 µm) | 470 µm (136 µm–520 µm) | 4.7 cm (1.4 cm–5.2 cm) | 4.7 m (1.4 m–5.2 m) | 469 m (139 m–517 m) |
| 50° | 9.7 µm (2.8 µm–11 µm) | 968 µm (280 µm–1.1 mm) | 9.7 cm (2.8 cm–11 cm) | 9.7 m (2.8 m–11 m) | 967 m (286 m–1.1 km) |
| 70° | 22 µm (6.4 µm–25 µm) | 2.2 mm (643 µm–2.5 mm) | 22 cm (6.4 cm–25 cm) | 22 m (6.5 m–25 m) | 2.2 km (665 m–2.5 km) |
| 85° | 93 µm (27 µm–102 µm) | 9.3 mm (2.7 mm–1 cm) | 93 cm (27 cm–1 m) | 93 m (27 m–102 m) | 9.2 km (2.9 km–11 km) |

*Why it fails:* lines of longitude lean towards each other on the way to the pole, and the shortcut takes them as parallel. The error grows with the square of the distance: at 50°, ten times further is 100 times worse. Near a pole it is useless.

**What I did not expect.** At the equator the shortcut is almost perfect for east and north, and still wrong for height. A flat map does not fall away with the Earth. The ground does, by about the same amount at every latitude:

| Distance from the site | 10 m | 100 m | 1 km | 10 km | 100 km |
|---|--:|--:|--:|--:|--:|
| The ground is lower than the flat map by | 7.8 µm | 783 µm | 7.8 cm | 7.8 m | 783 m |
| East and north are off by, at 50° | 9.7 µm | 968 µm | 9.7 cm | 9.7 m | 967 m |
| East and north are off by, at the equator | 0.7 nm | 4.9 nm | 5.1 µm | 5.1 mm | 5.1 m |

At 1 km that is enough to stop a small robot at a kerb that is not there. If robots share heights across a large site, use the exact way.

**A heading that is wrong by 1°:**

| Distance to the point | 10 m | 50 m | 200 m |
|---|--:|--:|--:|
| It lands wrong by | 17 cm | 87 cm | 3.5 m |

*Why it matters:* the error grows with distance and nothing cancels it. The spread is zero, because it is the same in every direction.

**Chaining 10,000 random 3D poses**, each 1 m long:

| Numbers | Position is off by | Direction is off by |
|---|--:|--:|
| float64 | 0.53 pm (0.22 pm–0.99 pm) | 6e-13° (4e-13–8e-13) |
| float32 | 310 µm (137 µm–595 µm) | 0.0003° (0.0002–0.0004) |
| float32, straightened every 100 | 195 µm (104 µm–382 µm) | 0.0002° (8e-05–0.0002) |

*Why it drifts:* every product is rounded, and the next one builds on it. Straightening the rotation every 100 steps helped the position by a factor of 1.6. It keeps the matrix a rotation, but it cannot know which way was right. With ordinary 64-bit numbers none of this matters.
<!-- limits:end -->
Each cell is 200 random cases with fixed seeds: the median, then the 10th to 90th percentile in brackets.

**The metres-per-degree shortcut**, against the exact way, by distance from the site:

| Latitude | 10 m | 100 m | 1 km | 10 km | 100 km |
|--:|--:|--:|--:|--:|--:|
| 0° | 0.7 nm (0.15 nm–1.6 nm) | 4.9 nm (3.9 nm–6.6 nm) | 5.1 µm (4.2 µm–6 µm) | 5.1 mm (4.2 mm–6 mm) | 5.1 m (4.2 m–6 m) |
| 30° | 4.7 µm (1.4 µm–5.2 µm) | 470 µm (136 µm–520 µm) | 4.7 cm (1.4 cm–5.2 cm) | 4.7 m (1.4 m–5.2 m) | 469 m (139 m–517 m) |
| 50° | 9.7 µm (2.8 µm–11 µm) | 968 µm (280 µm–1.1 mm) | 9.7 cm (2.8 cm–11 cm) | 9.7 m (2.8 m–11 m) | 967 m (286 m–1.1 km) |
| 70° | 22 µm (6.4 µm–25 µm) | 2.2 mm (643 µm–2.5 mm) | 22 cm (6.4 cm–25 cm) | 22 m (6.5 m–25 m) | 2.2 km (665 m–2.5 km) |
| 85° | 93 µm (27 µm–102 µm) | 9.3 mm (2.7 mm–1 cm) | 93 cm (27 cm–1 m) | 93 m (27 m–102 m) | 9.2 km (2.9 km–11 km) |

*Why it fails:* lines of longitude lean towards each other on the way to the pole, and the shortcut takes them as parallel. The error grows with the square of the distance: at 50°, ten times further is 100 times worse. Near a pole it is useless.

**What I did not expect.** At the equator the shortcut is almost perfect for east and north, and still wrong for height. A flat map does not fall away with the Earth. The ground does, by about the same amount at every latitude:

| Distance from the site | 10 m | 100 m | 1 km | 10 km | 100 km |
|---|--:|--:|--:|--:|--:|
| The ground is lower than the flat map by | 7.8 µm | 783 µm | 7.8 cm | 7.8 m | 783 m |
| East and north are off by, at 50° | 9.7 µm | 968 µm | 9.7 cm | 9.7 m | 967 m |
| East and north are off by, at the equator | 0.7 nm | 4.9 nm | 5.1 µm | 5.1 mm | 5.1 m |

At 1 km that is enough to stop a small robot at a kerb that is not there. If robots share heights across a large site, use the exact way.

**A heading that is wrong by 1°:**

| Distance to the point | 10 m | 50 m | 200 m |
|---|--:|--:|--:|
| It lands wrong by | 17 cm | 87 cm | 3.5 m |

*Why it matters:* the error grows with distance and nothing cancels it. The spread is zero, because it is the same in every direction.

**Chaining 10,000 random 3D poses**, each 1 m long:

| Numbers | Position is off by | Direction is off by |
|---|--:|--:|
| float64 | 0.53 pm (0.22 pm–0.99 pm) | 6e-13° (4e-13–8e-13) |
| float32 | 310 µm (137 µm–595 µm) | 0.0003° (0.0002–0.0004) |
| float32, straightened every 100 | 195 µm (104 µm–382 µm) | 0.0002° (8e-05–0.0002) |

*Why it drifts:* every product is rounded, and the next one builds on it. Straightening the rotation every 100 steps helped the position by a factor of 1.6. It keeps the matrix a rotation, but it cannot know which way was right. With ordinary 64-bit numbers none of this matters.

## The usual mistakes, and a one-line check for each

| Mistake | Check |
|---|---|
| Degrees read as radians | Is any angle in the code larger than 6.3? |
| A compass bearing used as an angle. A compass counts clockwise from north, the maths anticlockwise from east | Does the heading go up when the robot turns left? `from_compass` converts |
| y counted to the right. Cameras and some radars do this | Put something on the robot's left. Is y positive? |
| Quaternion parts in the wrong order. ROS and SciPy write w last, Eigen's constructor and many papers write it first | Does “no rotation” have its 1 where you think? `Pose.quaternion` makes you name the parts |
| A transform used the wrong way round | Does the robot's own origin, (0, 0), land on the robot? |
| The sensor's angle on its bracket forgotten | Is an object straight ahead of the robot at y = 0? |
| Latitude and longitude swapped | Is the first number ever above 90? |

## How it is tested

Against [pyproj](https://pyproj4.github.io/pyproj/) on 10,000 places from the deep sea to 20 km up, a tenth of them within a degree of a pole and a tenth on the date line: they agree to a thousandth of a millimetre. Rotations are compared with SciPy. The page's JavaScript must give the same answers as the Python, and each “What broke?” puzzle is checked to have exactly one answer.

```bash
pip install -r tests/requirements.txt -e .
python -m pytest tests
python examples/limits.py
python -m http.server -d playground                    # the page, at http://localhost:8000
```

**What it leaves out.** Map projections, time, and frames that move while you use them. For those use pyproj and ROS tf2.

MIT licensed. Until December 2026 this repo held one notebook that cut waypoints from a recorded drive. The package replaces it.

---

<sub>By <a href="https://github.com/sharathsrini">Sharath Srinivasan</a> · more work at <a href="https://sharathsrini.github.io">sharathsrini.github.io</a></sub>
