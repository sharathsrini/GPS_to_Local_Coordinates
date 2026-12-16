<p align="center"><img src="assets/banner.svg" width="100%" alt="GPS to Local Coordinates: Turning latitude and longitude into metres a vehicle can drive on"></p>

A planner works in metres on a flat map, but a GPS receiver gives latitude and longitude on a curved Earth. [`waypoint_cutter.ipynb`](waypoint_cutter.ipynb) bridges the two for a recorded drive: it reads logged GPS and compass readings, keeps every n-th point as a waypoint, converts them to a local x, y frame around a fixed base point, and then into the vehicle's own frame so a controller can follow them.

### How it works

```mermaid
flowchart LR
    L["Logged GPS + compass<br/>(.npy / .llh)"] --> C["cut_gps / cut_compass<br/>keep every n-th point"]
    C --> X["LL_TO_XY<br/>metres per degree<br/>at the base latitude"]
    X --> V["global_2_local<br/>rotate and shift by<br/>car position and heading"]
    V --> W(["Waypoints in<br/>vehicle frame"])
```

The conversion uses the series expansion for metres per degree of latitude and longitude at the base point, which is accurate to centimetres over the few hundred metres of a test site. The last step is a 2D rotation by the car's heading:

$$x' = (x - x_c)\cos\theta + (y - y_c)\sin\theta,\qquad y' = -(x - x_c)\sin\theta + (y - y_c)\cos\theta$$

### Run it

```bash
pip install numpy matplotlib jupyter
jupyter notebook waypoint_cutter.ipynb
```

Set `base_lat` and `base_lon` in the first cell to the origin of your own site and point the loader at your log.

### Related

[Transformations and Rotations](https://github.com/sharathsrini/Transformation-and-Rotations) covers the rotation maths; [Path Planning For Autonomous Vehicles](https://github.com/sharathsrini/Path-Planning-For-Autonomous-Vehicles) uses waypoints like these.

---

<sub>By <a href="https://github.com/sharathsrini">Sharath Srinivasan</a> · more work at <a href="https://sharathsrini.github.io">sharathsrini.github.io</a></sub>
