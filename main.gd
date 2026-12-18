@tool
extends Node3D
# The ground, lighting, camera and touch UI are built in code at runtime,
# same as always — no editor placement, no external files.
#
# The road network is different: click "Generate Road Network" in the
# Inspector (this script, in the editor) to build it. Every road segment,
# bend joint, lane-line piece and pavement block is created as its own real
# MeshInstance3D node, added under "RoadNetwork" and saved into the scene —
# so after generating, save the scene once, and from then on every one of
# those blocks is an ordinary node you can select, move or delete by hand,
# right in the editor, like anything else in the scene.

const GROUND_SIZE := Vector2(4000, 4000)
const GROUND_COLOR := Color(0.231, 0.455, 0.161) # muted, natural grass green

const CAMERA_SPEED := 30.0
const CAMERA_SPEED_FAST := 80.0
const MOUSE_SENSITIVITY := 0.003
const TOUCH_LOOK_SENSITIVITY := 0.0015
const PITCH_LIMIT := deg_to_rad(89)
const ZOOM_SENSITIVITY := 0.3
const SCROLL_ZOOM_STEP := 2.0
const JOYSTICK_RADIUS := 80.0
const JOYSTICK_KNOB_RADIUS := 32.0
const MAX_LOOK_DELTA := 60.0 # caps a single frame's look jump, so a stray touch/mouse event can't snap the camera

# Real road centerlines for Abuja's Central Area (major roads), taken from
# OpenStreetMap and converted to local meters, centered on their own
# bounding box. This is plain text data embedded in the script — no
# external file, no binary asset — just real-world road shapes instead of
# a made-up grid. One road per line, points as "x,y" separated by spaces.
const ROAD_WIDTH := 10.0
const ROAD_COLOR := Color(0.18, 0.18, 0.2)
const ROAD_THICKNESS := 0.3 # the road is an actual raised slab, not a flat plane

# A thin painted line down the middle of every road, drawn as its own
# blocks that just follow the same road points — no new points, no change
# to where roads start/end or meet, so it can't affect road topology.
const LINE_WIDTH := 0.3
const LINE_COLOR := Color(0.9, 0.85, 0.3)
const LINE_THICKNESS := 0.05

# Block pavement running alongside each road, on both sides, as a raised
# cuboid (not a flat painted strip).
const SIDEWALK_WIDTH := 2.0
const SIDEWALK_COLOR := Color(0.62, 0.6, 0.56)
const SIDEWALK_HEIGHT := 0.45 # a bit above ROAD_THICKNESS, like a real curb

const ROAD_NETWORK_NAME := "RoadNetwork"

const ROAD_DATA := """
25.0,-478.2 -4.3,-524.0
824.7,-1025.1 820.6,-1030.8 768.8,-1112.3 694.8,-1228.2 687.0,-1240.1 679.8,-1251.2 557.4,-1444.9 549.5,-1458.7 544.2,-1467.8 417.9,-1669.5 415.2,-1673.6
-620.2,-1496.1 -639.0,-1528.6 -662.1,-1568.5 -663.8,-1571.9 -677.0,-1595.3 -683.3,-1608.7 -693.0,-1629.4 -705.2,-1656.5 -715.3,-1682.0 -722.0,-1701.2 -734.4,-1744.1
-787.8,-897.8 -689.2,-959.9 -683.0,-963.9 -621.2,-1003.9
-820.7,-876.2 -787.8,-897.8
-1594.0,-387.4 -1473.3,-464.3 -1466.3,-469.0 -1366.0,-533.1 -1342.0,-548.7 -1226.4,-621.1
434.3,-739.5 408.6,-782.0
396.2,-774.3 423.5,-732.6
408.6,-782.0 406.0,-786.1 289.9,-972.3 282.4,-983.8 274.0,-996.4 154.9,-1186.7 145.2,-1201.3 137.2,-1214.0 114.3,-1249.3 75.8,-1308.8 19.1,-1396.3 16.5,-1399.9
423.5,-732.6 426.2,-728.4 483.8,-638.2 541.1,-548.4 544.4,-543.0 548.1,-536.9 575.7,-491.1 617.6,-423.3 623.1,-414.5
638.4,-421.5 631.5,-432.1 613.6,-460.8 561.1,-545.3 557.4,-551.0 553.9,-556.7 494.9,-648.6 437.1,-734.5 434.3,-739.5
623.1,-414.5 659.4,-354.2
674.5,-362.6 638.4,-421.5
-1356.5,-852.1 -1344.6,-858.9 -1308.7,-881.4
-836.0,-1387.5 -828.2,-1376.0 -805.0,-1338.9
-1211.7,-621.7 -1209.7,-618.6 -1188.6,-586.0 -1151.1,-528.0 -1140.7,-511.8 -1121.2,-481.6 -1100.0,-448.7 -1090.8,-434.5 -1081.9,-420.8 -1077.6,-414.0 -1007.1,-304.1 -1005.0,-300.8 -988.6,-274.5 -939.0,-194.6 -879.3,-98.5 -822.4,-7.0 -819.9,-2.6
-752.0,-1254.5 -759.9,-1248.6 -778.9,-1234.5 -808.6,-1215.3 -944.4,-1128.0 -948.0,-1125.8 -959.9,-1118.5 -1059.4,-1056.2 -1083.8,-1040.2
-208.8,933.1 -215.4,921.5 -278.8,822.6 -314.2,767.6 -320.3,758.4 -359.4,697.1 -366.6,685.4 -405.7,623.2 -410.6,614.6 -417.8,602.9 -448.7,553.7 -535.7,420.1 -655.1,228.4 -662.7,216.1 -710.1,140.7 -735.4,101.3 -743.5,88.6 -776.0,37.2 -777.8,34.4 -779.6,31.6
-122.9,-262.8 -94.8,-216.3 -83.7,-199.0 -63.0,-164.7 -59.3,-159.0 -54.2,-151.2
-805.0,-1338.9 -773.7,-1289.2 -758.2,-1264.0 -752.0,-1254.5
-241.6,-451.0 -205.5,-392.9
-1363.4,-863.7 -1356.5,-852.1 -1300.1,-759.3 -1241.2,-668.6 -1237.7,-663.3
-694.4,-981.1 -674.7,-987.9 -663.6,-993.5 -652.3,-999.1 -626.0,-1014.5
-547.8,-1380.5 -575.5,-1426.0
-785.4,-924.5 -694.4,-981.1
-575.5,-1426.0 -620.2,-1496.1
-373.7,-225.5 -386.8,-245.5 -401.4,-267.2
-401.4,-267.2 -404.3,-271.6 -463.2,-365.1 -475.2,-383.9 -524.1,-460.6 -534.1,-476.2 -536.2,-479.6 -546.5,-496.5 -562.2,-522.1 -598.1,-579.6 -602.9,-586.8 -609.1,-595.9 -660.2,-677.2 -672.0,-695.3 -712.9,-758.1 -791.5,-881.4 -794.5,-886.2
-938.9,-1086.6 -870.4,-980.4 -836.0,-924.9 -832.5,-919.0
-807.3,-878.5 -804.2,-873.5 -725.6,-750.0 -672.9,-669.1 -610.0,-569.9 -548.8,-471.4 -546.9,-468.3 -471.7,-349.1 -416.7,-263.9 -413.3,-258.4
-385.9,-218.1 -383.6,-213.8 -379.4,-207.5 -318.6,-112.3 -316.1,-108.4 -313.6,-104.5 -268.8,-34.3 -261.8,-23.4 -218.8,44.5 -211.3,56.1 -201.0,71.9 -179.2,105.5 -168.9,122.7 -153.8,146.6 -92.3,241.0 -89.0,246.1
-820.2,-928.0 -823.2,-932.7 -857.6,-989.2 -925.9,-1092.5
-413.3,-258.4 -399.4,-238.3 -385.9,-218.1
-625.8,-1061.6 -609.5,-1034.8 -592.0,-1006.5
-742.6,-1240.3 -727.0,-1216.7 -681.6,-1147.9 -661.1,-1116.7 -658.5,-1112.7 -625.8,-1061.6
-10.7,-1443.9 -13.6,-1447.9 -128.2,-1631.0 -131.6,-1637.0 -134.6,-1641.5 -239.4,-1806.0 -252.7,-1826.6 -259.5,-1837.4 -278.9,-1867.9
-4.3,-524.0 -53.6,-600.9 -78.3,-639.4 -134.3,-727.6 -140.2,-736.7 -150.6,-753.2 -205.4,-840.2 -234.0,-885.4 -276.5,-948.8 -338.4,-1052.0 -342.9,-1059.6 -391.3,-1134.3
2.7,-1392.9 6.0,-1387.9 65.8,-1296.3 122.9,-1205.5 127.1,-1198.0 130.9,-1191.8 140.2,-1177.2 160.5,-1145.0 202.2,-1079.7 260.7,-987.8 268.6,-975.1 276.0,-963.8 331.9,-875.9 393.4,-778.2 396.2,-774.3
-23.5,-1435.4 2.7,-1392.9
24.9,-1413.5 131.0,-1477.1 156.6,-1492.6
-568.1,-1035.8 -564.3,-1038.0 -430.6,-1121.8
-930.3,-806.3 -820.7,-876.2
-1098.3,-736.6 -1206.8,-669.1 -1242.6,-645.2 -1331.5,-587.9 -1374.5,-560.4 -1397.9,-545.0 -1409.5,-536.2 -1420.9,-526.6 -1436.7,-511.3
-1083.8,-1040.2 -1124.2,-1012.8 -1226.2,-947.4 -1314.8,-892.4
-628.5,-118.8 -637.3,-113.4 -791.3,-17.0
-111.4,-1322.2 -81.6,-1343.1 -13.4,-1388.7
-1091.0,-720.0 -936.6,-815.8
-1308.7,-881.4 -1251.9,-916.0 -1159.8,-976.2 -1076.9,-1030.7
-529.5,-182.7 -555.0,-166.5 -628.5,-118.8
-638.5,-1038.0 -702.0,-997.9 -709.7,-993.0 -766.0,-957.6 -805.8,-932.6
-1103.8,-743.6 -1211.2,-675.2
-621.2,-1003.9 -568.1,-1035.8
-1436.7,-511.3 -1418.1,-518.2 -1406.3,-523.2 -1391.5,-530.9 -1363.5,-547.2 -1232.7,-631.1 -1198.0,-652.7 -1091.0,-720.0
-1076.9,-1030.7 -1052.7,-1046.0 -1034.8,-1057.0 -1023.4,-1065.0 -972.5,-1097.2 -953.2,-1108.3 -951.8,-1109.2 -941.4,-1116.0 -938.5,-1117.9 -922.1,-1127.7 -893.9,-1145.7 -848.4,-1175.0 -800.7,-1203.9 -756.0,-1231.6 -742.6,-1240.3
-945.1,-830.5 -1098.3,-736.6
-1237.7,-663.3 -1211.7,-621.7
-1225.1,-671.8 -1228.0,-676.6 -1344.6,-858.9 -1351.6,-870.7
810.3,-1017.6 821.6,-1000.3
834.8,-1009.9 824.7,-1025.1
579.0,-866.7 566.9,-858.8 539.7,-840.8 434.7,-777.0
18.1,-513.1 -15.4,-492.1
401.3,-1665.2 404.3,-1660.8 421.7,-1634.1 445.3,-1594.3 529.2,-1459.7 535.3,-1449.9 543.2,-1437.0 569.2,-1394.5 666.6,-1243.3 673.5,-1232.2 681.3,-1219.6 736.0,-1136.5 780.4,-1064.0 806.7,-1022.7 810.3,-1017.6
645.5,-916.9 628.5,-904.3 608.1,-887.3 579.0,-866.7
-220.5,-376.1 -287.3,-334.3 -383.8,-273.5
-15.4,-492.1 -173.0,-393.3
-172.6,-337.2 -122.9,-262.8
585.1,-856.6 610.2,-869.4 632.0,-879.8 650.8,-889.3 660.3,-894.2
1139.2,-1061.5 1108.3,-1069.8 1054.7,-1082.6 1036.1,-1086.3 1019.8,-1089.1 1005.2,-1090.4 991.1,-1089.7 978.5,-1087.8 941.0,-1076.6 921.3,-1071.2 905.6,-1065.7 891.5,-1060.0 879.7,-1054.2 866.1,-1046.7 841.2,-1031.3
-173.0,-393.3 -213.5,-368.0
-1.5,-469.8 33.5,-491.8
12.6,-524.8 -22.0,-501.7
33.5,-491.8 133.0,-557.2 405.5,-730.5
-213.5,-368.0 -380.7,-265.3
660.3,-894.2 734.6,-940.2 808.1,-985.9 823.9,-996.6
-179.7,-401.5 -220.5,-376.1
550.1,-864.0 422.6,-783.5
742.1,-989.0 712.5,-961.9 694.2,-949.3 670.0,-933.5 645.5,-916.9
-22.0,-501.7 -35.6,-492.3 -94.9,-454.7 -123.0,-437.0 -179.7,-401.5
-205.5,-392.9 -172.6,-337.2
1067.5,-637.9 1057.2,-653.5 1041.4,-680.4 1034.0,-693.0 1029.8,-699.5 1010.2,-733.1 997.7,-752.4 987.2,-769.5 967.1,-799.9 962.5,-807.1 959.0,-812.5 837.7,-1005.5 834.8,-1009.9
-841.8,-910.5 -952.4,-839.7
-33.5,-1422.9 -136.0,-1358.0
386.1,-761.9 255.1,-679.5 140.9,-607.6 12.6,-524.8
-587.8,-1070.0 -599.7,-1062.5 -638.5,-1038.0
-128.7,-1347.8 -167.8,-1321.1 -275.9,-1252.6 -307.6,-1232.8 -347.4,-1209.0
-162.2,-369.2 -153.3,-374.8 -144.2,-380.5 -91.3,-413.6 -1.5,-469.8
-633.6,-1029.1 -648.0,-1020.2 -661.4,-1010.5 -677.4,-997.4 -694.4,-981.1
-805.8,-932.6 -841.8,-910.5
-806.5,-10.2 -809.5,-15.1 -867.9,-107.6 -927.8,-202.5 -996.2,-307.7 -1054.4,-399.6 -1072.1,-427.5 -1081.2,-441.1 -1102.3,-475.3 -1116.3,-496.3 -1158.2,-564.4 -1196.6,-626.8 -1198.9,-630.4
799.3,-1005.1 778.7,-992.5 735.2,-965.3 700.4,-942.6 650.2,-909.8
-626.1,-107.2 -684.3,-71.5 -786.3,-8.3
-375.6,-1157.7 -329.0,-1186.3
-1211.2,-675.2 -1246.5,-652.8
394.9,-752.0 18.1,-513.1
-367.9,-240.3 -323.3,-268.2 -234.1,-324.1 -193.8,-349.4
16.5,-1399.9 -10.7,-1443.9
594.5,-845.0 605.0,-855.1 617.1,-868.8 626.5,-878.5 637.7,-887.6 648.0,-895.8 657.7,-902.1
434.7,-777.0 394.9,-752.0
-383.8,-273.5 -428.4,-246.7
-779.6,31.6 -806.5,-10.2
-436.8,-1131.5 -382.6,-1165.8
-1192.0,-643.4 -1084.3,-711.3
-832.7,9.7 -940.7,78.9 -952.1,86.0 -1071.3,160.6 -1092.1,173.3 -1143.8,206.5 -1197.0,240.7
-382.6,-1165.8 -336.6,-1194.1
-400.3,-1188.2 -450.5,-1155.5
-13.4,-1388.7 24.9,-1413.5
132.5,-1527.3 115.9,-1517.8 2.7,-1445.9
-952.4,-839.7 -978.4,-823.1 -997.5,-811.0 -1076.1,-761.1 -1103.8,-743.6
401.0,-742.0 441.5,-767.8
448.2,-756.1 467.3,-767.4 542.8,-809.2 564.2,-822.3 572.9,-828.4 579.2,-832.9 594.5,-845.0
441.5,-767.8 585.1,-856.6
-430.6,-1131.5 -375.6,-1157.7
-423.7,-238.8 -523.0,-173.6
-393.6,-1179.7 -446.6,-1145.7
-450.5,-1155.5 -456.2,-1151.9 -587.8,-1070.0
-347.4,-1209.0 -393.6,-1179.7
-575.3,-1045.3 -436.8,-1131.5
-523.0,-173.6 -626.1,-107.2
650.2,-909.8 634.9,-900.5 621.4,-894.1 606.9,-888.7 591.8,-883.5 573.5,-875.9
-404.3,-217.5 -367.9,-240.3
-391.3,-1134.3 -424.3,-1186.6
-791.3,-17.0 -832.7,9.7
-424.3,-1186.6 -443.5,-1216.4 -482.3,-1277.6 -490.3,-1290.6 -503.8,-1312.8 -519.9,-1337.8 -540.5,-1368.9
-336.6,-1194.1 -296.8,-1219.0 -267.9,-1236.8 -147.0,-1313.6 -117.4,-1332.7
-1246.5,-652.8 -1357.7,-582.4 -1378.8,-569.1 -1479.5,-506.2 -1493.2,-497.9 -1614.8,-421.1
805.0,-996.2 846.2,-1022.2
405.5,-730.5 448.2,-756.1
2.7,-1445.9 -33.5,-1422.9
-352.0,-1219.3 -400.3,-1188.2
-819.9,-2.6 -792.5,39.7
-792.5,39.7 -790.5,42.8 -789.1,45.3 -787.2,48.3 -715.1,160.7 -672.8,222.8 -665.4,234.9 -545.8,426.5 -459.8,559.6 -428.2,609.7 -420.9,621.5 -377.4,691.9 -370.1,703.7 -331.1,763.4 -302.8,808.1 -288.6,830.6 -226.9,927.6 -220.0,939.3
-785.4,-924.5 -799.3,-921.3 -817.6,-912.5 -837.5,-901.6 -945.1,-830.5
841.2,-1031.3 799.3,-1005.1
573.5,-875.9 550.1,-864.0
-136.0,-1358.0 -174.1,-1333.2 -304.2,-1249.2 -352.0,-1219.3
-832.5,-919.0 -807.3,-878.5
-380.7,-265.3 -423.7,-238.8
-786.3,-8.3 -827.0,17.2
657.7,-902.1 705.3,-933.3 805.0,-996.2
-936.6,-815.8 -828.3,-885.8 -810.3,-898.7 -795.3,-911.4 -785.4,-924.5
172.4,-1504.8 184.8,-1515.8 196.7,-1528.8 214.2,-1546.7 220.9,-1552.2 233.0,-1561.0
-1084.3,-711.3 -1056.5,-728.0 -961.7,-786.2 -930.3,-806.3
156.6,-1492.6 172.4,-1504.8
-592.0,-1006.5 -569.9,-971.3 -539.1,-922.4 -537.8,-920.3 -525.5,-900.1 -490.6,-844.0 -442.8,-769.1 -420.0,-733.2 -402.4,-705.6 -396.5,-696.0 -355.5,-630.8 -343.5,-611.2 -298.6,-540.9 -275.9,-505.1 -262.5,-483.8 -241.6,-451.0
-794.5,-886.2 -820.2,-928.0
-428.4,-246.7 -529.5,-182.7
-1226.4,-621.1 -1192.0,-643.4
-626.0,-1014.5 -575.3,-1045.3
-583.3,-1060.2 -633.6,-1029.1
422.6,-783.5 386.1,-761.9
-329.0,-1186.3 -283.4,-1214.0 -217.7,-1254.9 -140.6,-1303.5 -111.4,-1322.2
-1198.9,-630.4 -1225.1,-671.8
-446.6,-1145.7 -583.3,-1060.2
-193.8,-349.4 -162.2,-369.2
561.9,-326.1 592.4,-344.5 684.8,-402.0 747.9,-439.9 837.9,-493.9 923.7,-540.3 954.5,-555.3 998.9,-575.4 1043.5,-592.5 1096.7,-609.5 1135.6,-619.9 1184.4,-629.6 1249.1,-642.8 1288.3,-646.2 1321.8,-647.2 1394.8,-647.2 1459.3,-644.3 1560.3,-629.3 1643.9,-609.4 1689.3,-593.9 1733.6,-577.5 1802.1,-550.4
1811.2,-566.1 1789.0,-574.9 1738.9,-596.2 1693.2,-611.3 1647.6,-624.8 1581.9,-641.8 1531.5,-651.9 1498.0,-658.4 1458.5,-662.8 1428.1,-664.2 1400.6,-666.1 1368.8,-665.9 1301.0,-664.5 1239.7,-658.0 1160.3,-646.1 1125.2,-638.9 1077.8,-626.5 1034.7,-609.6 1002.3,-597.4 937.7,-568.5 900.0,-548.7 761.2,-468.7 581.5,-357.6 532.0,-327.5
-117.8,180.6 -132.4,149.8 -134.9,141.9 -134.5,134.6 -133.0,129.3 -129.4,124.9 -117.6,115.6 -53.5,76.4 -31.6,63.0 138.2,-43.0 222.2,-94.5 300.5,-142.1 331.5,-161.0 397.5,-199.8 481.0,-249.0
-54.2,-151.2 -51.2,-146.2
148.9,-284.4 140.9,-296.1 120.7,-327.5 110.9,-343.6 84.2,-385.9 31.4,-468.6 25.0,-478.2
827.5,-463.0 855.9,-480.3 891.8,-499.1 934.3,-518.3 968.0,-531.7 999.4,-543.1 1032.1,-553.7 1090.6,-569.4
803.7,-516.3 657.1,-446.0 640.2,-436.8 631.5,-432.1
1041.5,-647.7 1000.2,-629.3 965.0,-611.8 929.5,-591.7 829.5,-531.6 803.7,-516.3
261.8,-107.3 219.6,-172.8
12.7,-46.0 53.9,16.6
-1709.0,608.4 -1700.8,596.6 -1696.7,591.1 -1692.7,587.1 -1613.6,534.4 -1524.4,475.4 -1451.2,434.4 -1378.7,388.0 -1301.3,339.8 -1241.0,302.2 -1215.8,286.1 -1161.5,250.1 -1130.1,227.5 -1124.7,223.7 -1075.9,192.1 -1023.2,159.8 -1001.1,145.6 -986.4,138.1 -960.9,124.6 -932.7,105.4 -820.1,35.0 -770.7,3.9 -718.2,-27.8 -669.6,-59.7 -617.5,-92.8
-827.0,17.2 -971.8,109.5 -979.2,115.5 -998.5,131.6 -1006.0,137.3 -1130.5,216.7 -1155.1,229.1 -1172.9,238.5 -1182.8,244.4 -1193.4,251.0
-611.8,-80.6 -514.0,-143.0
-514.0,-143.0 -404.3,-217.5
-1229.6,1867.9 -1194.4,1848.9 -1098.9,1796.0 -1008.9,1738.7 -970.0,1714.7 -960.7,1708.9 -936.8,1693.1 -883.6,1657.6 -854.2,1636.0 -794.4,1591.9 -749.7,1556.8 -741.4,1550.6 -717.3,1530.3 -677.5,1491.2 -644.3,1455.1 -634.6,1443.4 -616.7,1421.8 -597.9,1395.7 -577.9,1364.4 -543.1,1308.4 -536.4,1297.9 -532.5,1289.7 -522.3,1266.4 -504.6,1225.1 -480.1,1172.3 -463.9,1142.0 -450.2,1121.8 -437.4,1103.2 -408.8,1068.5 -396.9,1056.7 -376.3,1037.9 -354.2,1019.0 -330.2,1001.9 -295.1,980.1 -258.1,959.7 -220.0,939.3 -208.8,933.1 -191.1,923.1 -171.1,910.4 -143.8,889.6 -117.7,866.9 -99.0,847.0 -78.1,822.8 -60.2,800.0 -56.6,795.5 -37.1,762.4 -19.4,727.8 -6.0,695.7 4.5,665.3 11.0,639.7 16.0,614.5 19.5,591.1 21.8,564.3 23.4,534.4 22.6,508.0 19.4,476.7 13.5,442.9 8.1,421.4 1.1,398.7 -6.1,375.0 -12.2,357.5 -20.4,340.1 -30.9,319.0 -53.4,281.0 -75.0,246.0 -78.4,240.3 -81.8,235.3 -91.5,220.5 -117.8,180.6 -142.6,141.2 -158.2,116.7 -169.5,98.0 -196.3,56.8 -250.8,-30.5 -257.4,-41.2 -270.4,-62.0 -294.9,-101.8 -302.9,-114.7 -371.1,-222.8 -373.7,-225.5
-290.9,-1860.4 -271.4,-1829.9 -264.4,-1819.2 -146.5,-1633.9 -143.8,-1629.6 -140.0,-1623.5 -83.6,-1529.8 -26.3,-1439.8 -23.5,-1435.4
-752.0,-1254.5 -742.6,-1240.3
821.6,-1000.3 823.9,-996.6 847.8,-958.1 885.6,-898.3 946.4,-804.8 950.5,-798.3 954.4,-792.0 1005.2,-707.2 1013.1,-694.5 1022.5,-679.7 1030.3,-667.1 1034.9,-659.2 1041.5,-647.7 1051.5,-632.1
219.6,-172.8 180.1,-235.1 148.9,-284.4
449.8,-306.2 320.8,-228.4 297.2,-211.1 97.9,-90.1 67.4,-70.2 -61.7,7.4 -88.0,23.0 -150.1,57.6 -168.4,63.9 -175.5,64.4 -182.5,63.7 -196.3,56.8
535.0,1273.0 728.0,961.7 733.5,953.2 805.2,837.5 811.3,826.4 863.2,733.3 887.3,680.7 909.5,627.9 926.4,579.9 935.4,550.5 939.6,536.8 946.1,504.1 954.6,456.1 957.1,430.2 960.1,356.5 960.2,344.4 960.5,319.4 959.7,282.6 957.1,252.1 950.0,201.2 941.1,157.3 934.6,129.6 922.8,90.5 912.8,62.3 907.4,47.2 902.7,35.5 868.9,-40.5 841.6,-93.5 809.1,-151.3 779.2,-201.0 743.7,-256.0 708.6,-311.9 678.7,-356.0 674.5,-362.6
659.4,-354.2 663.5,-347.5 671.2,-336.4 684.8,-316.9 764.2,-193.8 796.3,-136.3 803.6,-122.8 851.3,-35.2 885.5,42.6 890.0,53.5 905.2,92.9 917.3,132.0 924.5,160.8 932.4,202.5 939.2,251.9 941.6,281.8 943.0,318.6 942.9,344.1 942.8,356.5 941.1,381.7 936.0,454.9 927.4,501.0 920.6,533.1 917.3,544.6 908.2,575.3 892.9,620.2 870.5,674.5 846.4,725.9 795.2,817.5 789.5,828.3 718.6,944.1 713.1,952.6 569.4,1184.6 519.6,1264.9
-51.2,-146.2 -44.8,-136.5 12.7,-46.0
846.2,-1022.2 855.5,-1028.1 869.0,-1036.0 885.0,-1045.1 903.2,-1053.6 923.0,-1060.3 946.0,-1065.9 965.8,-1069.7 988.5,-1071.7
-1811.2,675.0 -1709.0,608.4 -1625.1,555.3 -1509.1,483.1 -1492.8,472.0 -1248.8,319.5 -1166.1,268.8 -1121.1,239.1 -904.1,97.6 -771.4,12.4 -611.8,-80.6
175.3,-1537.6 162.7,-1528.7 10.1,-1433.6 -25.6,-1412.2 -128.7,-1347.8
-117.4,-1332.7 -17.1,-1397.6 20.2,-1421.4 163.1,-1514.8 181.0,-1525.8
823.9,-996.6 837.7,-1005.5
-540.5,-1368.9 -547.8,-1380.5
-852.6,-1412.2 -836.0,-1387.5
-1069.9,-1666.6 -1041.7,-1633.1 -985.3,-1574.0 -928.4,-1509.9 -852.6,-1412.2
678.7,-356.0 694.5,-368.2 793.3,-439.3 827.5,-463.0
-925.9,-1092.5 -941.4,-1116.0 -948.0,-1125.8
-959.9,-1118.5 -953.2,-1108.3 -938.9,-1086.6
527.8,-276.6 663.5,-347.5
53.9,16.6 120.4,123.6 175.4,209.7 225.9,287.8 250.6,329.3 262.9,356.1 277.9,386.0 292.2,429.3 304.9,476.5
664.2,456.4 656.3,394.9 651.8,373.8 650.2,366.3 643.6,345.4 625.6,303.6 604.0,258.6 592.1,241.1 556.6,200.2 546.9,192.8 508.7,156.6 455.6,114.7 405.6,76.8 394.2,65.3 356.0,26.3 315.6,-24.6 296.7,-52.3 275.2,-86.0 261.8,-107.3
617.6,-423.3 449.8,-306.2
481.0,-249.0 527.8,-276.6
631.5,-432.1 617.6,-423.3
663.5,-347.5 678.7,-356.0
820.6,-1030.8 806.7,-1022.7
806.7,-1022.7 777.9,-1008.4 755.6,-996.9 742.1,-989.0
-512.1,-160.1 -497.7,-168.3 -433.1,-209.2 -377.6,-244.7 -347.6,-264.9 -327.6,-279.6 -112.3,-417.2 249.5,-646.1 401.0,-742.0
-617.5,-92.8 -512.1,-160.1
"""

@export_tool_button("Generate Road Network") var generate_road_network_button: Callable = _generate_road_network

var camera: Camera3D
var yaw := 0.0
var pitch := deg_to_rad(-25)

# Pinch-to-zoom tracking: just enough per-finger position bookkeeping to
# tell "one finger" (look) apart from "two fingers" (pinch) — the look
# itself still uses the finger's own relative motion, same as before.
# The joystick finger is tracked completely separately and never enters
# this dictionary, so it can never be mistaken for a look or pinch finger.
var touch_positions := {} # index -> Vector2
var pinch_last_distance := -1.0

var joystick_visual: Node2D
var joystick_index := -1
var joystick_origin := Vector2.ZERO
var joystick_vector := Vector2.ZERO # x: right, y: screen-down, each -1..1


func _ready() -> void:
	if Engine.is_editor_hint():
		return
	_build_environment()
	_build_ground()
	_build_light()
	_build_camera()
	_build_touch_ui()
	if not DisplayServer.is_touchscreen_available():
		Input.set_mouse_mode(Input.MOUSE_MODE_CAPTURED)


func _build_environment() -> void:
	var env := Environment.new()
	env.background_mode = Environment.BG_SKY
	env.sky = Sky.new()
	env.sky.sky_material = ProceduralSkyMaterial.new()
	env.ambient_light_source = Environment.AMBIENT_SOURCE_SKY

	var world_env := WorldEnvironment.new()
	world_env.name = "WorldEnvironment"
	world_env.environment = env
	add_child(world_env)


func _build_ground() -> void:
	var ground := StaticBody3D.new()
	ground.name = "Ground"
	add_child(ground)

	var mesh_instance := MeshInstance3D.new()
	mesh_instance.name = "GroundMesh"
	var plane_mesh := PlaneMesh.new()
	plane_mesh.size = GROUND_SIZE
	mesh_instance.mesh = plane_mesh

	var material := StandardMaterial3D.new()
	material.albedo_color = GROUND_COLOR
	mesh_instance.material_override = material
	ground.add_child(mesh_instance)

	var collision_shape := CollisionShape3D.new()
	collision_shape.name = "GroundCollision"
	var box_shape := BoxShape3D.new()
	box_shape.size = Vector3(GROUND_SIZE.x, 0.1, GROUND_SIZE.y)
	collision_shape.shape = box_shape
	collision_shape.position.y = -0.05
	ground.add_child(collision_shape)


func _generate_road_network() -> void:
	var existing := get_node_or_null(ROAD_NETWORK_NAME)
	if existing:
		existing.free()

	var scene_root: Node = self
	if Engine.is_editor_hint() and get_tree() and get_tree().edited_scene_root:
		scene_root = get_tree().edited_scene_root

	var network := Node3D.new()
	network.name = ROAD_NETWORK_NAME
	_add_owned_child(self, network, scene_root)

	var road_material := StandardMaterial3D.new()
	road_material.albedo_color = ROAD_COLOR
	road_material.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED

	var line_material := StandardMaterial3D.new()
	line_material.albedo_color = LINE_COLOR
	line_material.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED

	var sidewalk_material := StandardMaterial3D.new()
	sidewalk_material.albedo_color = SIDEWALK_COLOR
	sidewalk_material.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED

	var roads_node := Node3D.new()
	roads_node.name = "Roads"
	_add_owned_child(network, roads_node, scene_root)

	var lines_node := Node3D.new()
	lines_node.name = "RoadLines"
	_add_owned_child(network, lines_node, scene_root)

	var sidewalks_node := Node3D.new()
	sidewalks_node.name = "Sidewalks"
	_add_owned_child(network, sidewalks_node, scene_root)

	var paths := _parse_road_data()
	var sidewalk_offset := ROAD_WIDTH * 0.5 + SIDEWALK_WIDTH * 0.5

	for i in range(paths.size()):
		var points: Array = paths[i]

		var road_group := Node3D.new()
		road_group.name = "Road_%d" % i
		_add_owned_child(roads_node, road_group, scene_root)
		_build_strip_nodes(road_group, points, ROAD_WIDTH, 0.0, ROAD_THICKNESS, road_material, "Road_%d" % i, scene_root)

		var line_group := Node3D.new()
		line_group.name = "Line_%d" % i
		_add_owned_child(lines_node, line_group, scene_root)
		_build_strip_nodes(line_group, points, LINE_WIDTH, ROAD_THICKNESS, ROAD_THICKNESS + LINE_THICKNESS, line_material, "Line_%d" % i, scene_root)

		var left_points := _offset_path(points, 1.0, sidewalk_offset)
		var right_points := _offset_path(points, -1.0, sidewalk_offset)

		var sidewalk_left_group := Node3D.new()
		sidewalk_left_group.name = "Sidewalk_%d_L" % i
		_add_owned_child(sidewalks_node, sidewalk_left_group, scene_root)
		_build_strip_nodes(sidewalk_left_group, left_points, SIDEWALK_WIDTH, 0.0, SIDEWALK_HEIGHT, sidewalk_material, "Sidewalk_%d_L" % i, scene_root)

		var sidewalk_right_group := Node3D.new()
		sidewalk_right_group.name = "Sidewalk_%d_R" % i
		_add_owned_child(sidewalks_node, sidewalk_right_group, scene_root)
		_build_strip_nodes(sidewalk_right_group, right_points, SIDEWALK_WIDTH, 0.0, SIDEWALK_HEIGHT, sidewalk_material, "Sidewalk_%d_R" % i, scene_root)


func _add_owned_child(parent: Node, child: Node, scene_root: Node) -> void:
	parent.add_child(child)
	child.owner = scene_root


func _build_strip_nodes(parent: Node, points: Array, width: float, bottom_y: float, top_y: float, material: Material, name_prefix: String, scene_root: Node) -> void:
	# One real MeshInstance3D box per segment, plus one cylinder per point
	# to seal every bend (and junction, and dead end) regardless of the
	# turn's angle — same geometry idea as before, just as separate nodes
	# instead of one shared mesh.
	for i in range(points.size() - 1):
		var a: Vector2 = points[i]
		var b: Vector2 = points[i + 1]
		var length: float = a.distance_to(b)
		if length <= 0.0001:
			continue
		var dir := (b - a).normalized()
		var perp := Vector2(-dir.y, dir.x)
		var mid := (a + b) * 0.5

		var seg := MeshInstance3D.new()
		seg.name = "%s_Seg%d" % [name_prefix, i]
		var box := BoxMesh.new()
		box.size = Vector3(width, top_y - bottom_y, length)
		seg.mesh = box
		seg.material_override = material
		seg.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		var seg_basis := Basis(Vector3(perp.x, 0, perp.y), Vector3.UP, Vector3(dir.x, 0, dir.y))
		seg.transform = Transform3D(seg_basis, Vector3(mid.x, (bottom_y + top_y) * 0.5, mid.y))
		_add_owned_child(parent, seg, scene_root)

	for i in range(points.size()):
		var p: Vector2 = points[i]
		var joint := MeshInstance3D.new()
		joint.name = "%s_Joint%d" % [name_prefix, i]
		var cyl := CylinderMesh.new()
		cyl.top_radius = width * 0.5
		cyl.bottom_radius = width * 0.5
		cyl.height = top_y - bottom_y
		joint.mesh = cyl
		joint.material_override = material
		joint.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		joint.position = Vector3(p.x, (bottom_y + top_y) * 0.5, p.y)
		_add_owned_child(parent, joint, scene_root)


func _parse_road_data() -> Array:
	var paths := []
	for line in ROAD_DATA.split("\n"):
		var line_stripped := line.strip_edges()
		if line_stripped == "":
			continue
		var points := []
		for token in line_stripped.split(" "):
			var parts := token.split(",")
			points.append(Vector2(float(parts[0]), float(parts[1])))
		if points.size() >= 2:
			paths.append(points)
	return paths


func _offset_path(points: Array, side: float, offset_distance: float) -> Array:
	# A path running parallel to the given one, shifted sideways by
	# offset_distance — one point per input point, each pushed out along
	# the average of its neighboring segment directions, so the result
	# bends the same way the original does.
	var path := []
	var last := points.size() - 1
	for i in range(points.size()):
		var p: Vector2 = points[i]
		var dir := Vector2.ZERO
		if i > 0:
			var prev: Vector2 = points[i - 1]
			dir += (p - prev).normalized()
		if i < last:
			var next: Vector2 = points[i + 1]
			dir += (next - p).normalized()
		if dir.length() <= 0.0001:
			dir = Vector2.RIGHT
		else:
			dir = dir.normalized()
		var perp := Vector2(-dir.y, dir.x)
		path.append(p + perp * side * offset_distance)
	return path


func _build_light() -> void:
	var light := DirectionalLight3D.new()
	light.name = "Sun"
	light.rotation_degrees = Vector3(-45, -45, 0)
	light.shadow_enabled = true
	add_child(light)


func _build_camera() -> void:
	camera = Camera3D.new()
	camera.name = "Camera3D"
	camera.current = true
	camera.fov = 70
	camera.near = 0.5
	camera.far = 6000.0
	camera.position = Vector3(0, 6, 10)
	add_child(camera)
	camera.rotation.x = pitch
	camera.rotation.y = yaw


func _input(event: InputEvent) -> void:
	if Engine.is_editor_hint():
		return
	if event is InputEventKey and event.pressed and event.keycode == KEY_ESCAPE:
		if Input.get_mouse_mode() == Input.MOUSE_MODE_CAPTURED:
			Input.set_mouse_mode(Input.MOUSE_MODE_VISIBLE)
		else:
			Input.set_mouse_mode(Input.MOUSE_MODE_CAPTURED)
		return

	# Desktop look: mouse motion while the cursor is captured.
	if event is InputEventMouseMotion and Input.get_mouse_mode() == Input.MOUSE_MODE_CAPTURED:
		_apply_look(event.relative, MOUSE_SENSITIVITY)
		return

	# Desktop zoom: scroll wheel moves the camera forward/back.
	if event is InputEventMouseButton and event.pressed:
		if event.button_index == MOUSE_BUTTON_WHEEL_UP:
			_dolly(SCROLL_ZOOM_STEP)
		elif event.button_index == MOUSE_BUTTON_WHEEL_DOWN:
			_dolly(-SCROLL_ZOOM_STEP)

	if event is InputEventScreenTouch:
		if event.pressed:
			var size := get_viewport().get_visible_rect().size
			var in_joystick_zone: bool = event.position.x < size.x * 0.5 and event.position.y > size.y * 0.5
			if joystick_index == -1 and in_joystick_zone:
				# This finger becomes the joystick and is kept out of
				# touch_positions entirely, so look/pinch never sees it.
				joystick_index = event.index
				joystick_origin = event.position
				joystick_vector = Vector2.ZERO
				joystick_visual.queue_redraw()
			else:
				touch_positions[event.index] = event.position
				if touch_positions.size() == 2:
					pinch_last_distance = _pinch_distance()
		elif event.index == joystick_index:
			joystick_index = -1
			joystick_vector = Vector2.ZERO
			joystick_visual.queue_redraw()
		else:
			touch_positions.erase(event.index)
			pinch_last_distance = -1.0

	# Phone: the joystick finger (bottom-left quarter) moves the camera,
	# any other single finger looks around (same relative-motion math as
	# the mouse above, just driven by a finger drag), and two other
	# fingers together pinch to zoom the camera forward/back.
	elif event is InputEventScreenDrag:
		if event.index == joystick_index:
			var offset: Vector2 = event.position - joystick_origin
			var clamped := offset.limit_length(JOYSTICK_RADIUS)
			joystick_vector = clamped / JOYSTICK_RADIUS
			joystick_visual.queue_redraw()
		else:
			touch_positions[event.index] = event.position
			if touch_positions.size() >= 2:
				var distance := _pinch_distance()
				if pinch_last_distance > 0:
					_dolly((distance - pinch_last_distance) * ZOOM_SENSITIVITY)
				pinch_last_distance = distance
			else:
				_apply_look(event.relative, TOUCH_LOOK_SENSITIVITY)


func _pinch_distance() -> float:
	var positions := touch_positions.values()
	return positions[0].distance_to(positions[1])


func _build_touch_ui() -> void:
	var canvas := CanvasLayer.new()
	canvas.name = "TouchUI"
	canvas.layer = 10
	add_child(canvas)

	joystick_visual = Node2D.new()
	joystick_visual.name = "JoystickVisual"
	canvas.add_child(joystick_visual)
	joystick_visual.draw.connect(_draw_joystick)


func _draw_joystick() -> void:
	if joystick_index == -1:
		return
	joystick_visual.draw_circle(joystick_origin, JOYSTICK_RADIUS, Color(1, 1, 1, 0.15))
	var knob_pos := joystick_origin + joystick_vector * JOYSTICK_RADIUS
	joystick_visual.draw_circle(knob_pos, JOYSTICK_KNOB_RADIUS, Color(1, 1, 1, 0.35))


func _apply_look(relative: Vector2, sensitivity: float) -> void:
	var clamped_relative := relative.limit_length(MAX_LOOK_DELTA)
	yaw -= clamped_relative.x * sensitivity
	pitch -= clamped_relative.y * sensitivity
	pitch = clamp(pitch, -PITCH_LIMIT, PITCH_LIMIT)
	camera.rotation.y = yaw
	camera.rotation.x = pitch


func _dolly(amount: float) -> void:
	camera.global_position -= camera.global_transform.basis.z * amount


func _process(delta: float) -> void:
	if Engine.is_editor_hint():
		return
	var speed := CAMERA_SPEED_FAST if Input.is_key_pressed(KEY_SHIFT) else CAMERA_SPEED

	var right := 0.0
	var forward := 0.0
	if Input.is_key_pressed(KEY_W):
		forward += 1.0
	if Input.is_key_pressed(KEY_S):
		forward -= 1.0
	if Input.is_key_pressed(KEY_D):
		right += 1.0
	if Input.is_key_pressed(KEY_A):
		right -= 1.0
	if joystick_index != -1:
		right += joystick_vector.x
		forward += -joystick_vector.y # screen-up is forward

	var flat_len := Vector2(right, forward).length()
	if flat_len > 1.0:
		right /= flat_len
		forward /= flat_len

	# Forward/strafe follow the camera's actual look direction, pitch
	# included — looking up and pushing forward moves up, looking down
	# moves down. E/Q still add pure vertical movement on top of that.
	var input_dir := Vector3.ZERO
	input_dir += camera.global_transform.basis.x * right
	input_dir -= camera.global_transform.basis.z * forward
	if Input.is_key_pressed(KEY_E):
		input_dir += Vector3.UP
	if Input.is_key_pressed(KEY_Q):
		input_dir -= Vector3.UP

	if input_dir.length() > 0:
		camera.global_position += input_dir.normalized() * speed * delta
