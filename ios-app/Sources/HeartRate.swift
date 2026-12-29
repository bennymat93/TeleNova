import CoreBluetooth
import SwiftUI

// 11.18.0: window.TNNativeHR for web/sleep.js in the iPhone / iPad and the Mac app (one file for both; contract:
// src/qa/web/sleep/IOS.md, twin of Android's HeartRate.java): a standard Bluetooth heart-rate sensor (service 0x180D),
// a list to pick it from, notifications of 0x2A37, the battery 0x2A19 every 10 minutes, and a connection that comes
// back by itself. Bluetooth is touched only when the page calls start() ("connect a watch / band"), so the system asks
// for the permission there and nowhere else. Heart-rate values go to the page only: never logged, never sent anywhere.
final class HeartRate: NSObject, CBCentralManagerDelegate, CBPeripheralDelegate {
    private static let hrService = CBUUID(string: "180D"), hrMeasure = CBUUID(string: "2A37")
    private static let batService = CBUUID(string: "180F"), batLevel = CBUUID(string: "2A19")

    private let js: (String) -> Void
    private let show: (HrPickList) -> Void          // the app shows / hides its sheet
    private let hide: () -> Void
    private var central: CBCentralManager?
    private var sensor: CBPeripheral?
    private var list: HrPickList?
    private var answer: (([String: Any]?, String?) -> Void)?
    private var wanted = false, battery = -1
    private var batTimer: Timer?, connectTimer: Timer?

    init(js: @escaping (String) -> Void, show: @escaping (HrPickList) -> Void, hide: @escaping () -> Void) {
        self.js = js; self.show = show; self.hide = hide
    }

    /// the page's start(): answers once with {name, id} or an error word (denied, bt_off, no_ble, cancel, connect, no_hr)
    func start(_ done: @escaping ([String: Any]?, String?) -> Void) {
        stop()
        answer = done
        wanted = true
        central = CBCentralManager(delegate: self, queue: .main, options: [CBCentralManagerOptionShowPowerAlertKey: true])
    }

    func stop() {
        wanted = false
        batTimer?.invalidate(); batTimer = nil
        connectTimer?.invalidate(); connectTimer = nil
        central?.delegate = nil
        if central?.state == .poweredOn {
            central?.stopScan()
            if let s = sensor { central?.cancelPeripheralConnection(s) }
        }
        sensor?.delegate = nil
        sensor = nil; central = nil; battery = -1
        closeList()
        finish(nil, "stopped")
    }

    private func finish(_ info: [String: Any]?, _ err: String?) {
        let a = answer
        answer = nil
        a?(info, err)
    }

    private func fail(_ why: String) {
        finish(nil, why)                                // first: stop() would answer "stopped"
        stop()
    }

    private func closeList() {
        guard list != nil else { return }
        list = nil
        hide()
    }

    // ------------------------------------------------------------------ the radio
    func centralManagerDidUpdateState(_ c: CBCentralManager) {
        guard wanted else { return }
        switch c.state {
        case .poweredOn:
            if let s = sensor { c.connect(s); return }  // Bluetooth came back on while a sensor was in use
            guard answer != nil, list == nil else { return }
            let l = HrPickList()
            l.onPick = { [weak self] id in self?.picked(id) }
            l.onCancel = { [weak self] in self?.fail("cancel") }
            list = l
            show(l)
            // a sensor that another app (Apple's own, a training app) already holds does not advertise: ask the system
            c.retrieveConnectedPeripherals(withServices: [HeartRate.hrService]).forEach { l.add($0, rssi: -50) }
            c.scanForPeripherals(withServices: [HeartRate.hrService])
        case .unauthorized: fail("denied")
        case .unsupported: fail("no_ble")
        case .poweredOff:
            status(false)
            if answer != nil { fail("bt_off") }         // in use: stays wanted, .poweredOn connects again
        default: break                                  // resetting / unknown: another call follows
        }
    }

    func centralManager(_ c: CBCentralManager, didDiscover p: CBPeripheral, advertisementData: [String: Any], rssi: NSNumber) {
        list?.add(p, rssi: rssi.intValue, name: advertisementData[CBAdvertisementDataLocalNameKey] as? String)
    }

    private func picked(_ p: CBPeripheral) {
        guard let c = central, c.state == .poweredOn else { fail("bt_off"); return }
        c.stopScan()
        closeList()
        sensor = p
        p.delegate = self
        c.connect(p)
        // connect() itself never gives up: a first connection that takes this long will not come
        connectTimer = Timer.scheduledTimer(withTimeInterval: 20, repeats: false) { [weak self] _ in
            if self?.answer != nil { self?.fail("connect") }
        }
    }

    func centralManager(_ c: CBCentralManager, didConnect p: CBPeripheral) {
        p.discoverServices([HeartRate.hrService, HeartRate.batService])
    }

    func centralManager(_ c: CBCentralManager, didFailToConnect p: CBPeripheral, error: Error?) {
        if answer != nil { fail("connect") } else { again(p) }
    }

    func centralManager(_ c: CBCentralManager, didDisconnectPeripheral p: CBPeripheral, error: Error?) {
        guard wanted, p === sensor else { return }
        status(false)
        if answer != nil { fail("connect") } else { again(p) }
    }

    /// out of range, a watch that restarted: the request stays open until the sensor is back
    private func again(_ p: CBPeripheral) {
        DispatchQueue.main.asyncAfter(deadline: .now() + 2) { [weak self] in
            guard let self = self, self.wanted, p === self.sensor, let c = self.central, c.state == .poweredOn else { return }
            c.connect(p)
        }
    }

    // ------------------------------------------------------------------ the sensor
    func peripheral(_ p: CBPeripheral, didDiscoverServices error: Error?) {
        let all = p.services ?? []
        guard let hr = all.first(where: { $0.uuid == HeartRate.hrService }) else {
            if answer != nil { fail("no_hr") }
            return
        }
        p.discoverCharacteristics([HeartRate.hrMeasure], for: hr)
        if let b = all.first(where: { $0.uuid == HeartRate.batService }) { p.discoverCharacteristics([HeartRate.batLevel], for: b) }
    }

    func peripheral(_ p: CBPeripheral, didDiscoverCharacteristicsFor s: CBService, error: Error?) {
        if s.uuid == HeartRate.batService {
            guard let c = s.characteristics?.first(where: { $0.uuid == HeartRate.batLevel }) else { return }
            p.readValue(for: c)
            batTimer?.invalidate()
            batTimer = Timer.scheduledTimer(withTimeInterval: 600, repeats: true) { [weak p] _ in
                if p?.state == .connected { p?.readValue(for: c) }
            }
            return
        }
        guard let c = s.characteristics?.first(where: { $0.uuid == HeartRate.hrMeasure }) else {
            if answer != nil { fail("no_hr") }
            return
        }
        p.setNotifyValue(true, for: c)
    }

    /// the subscription is where a sensor that needs pairing says no: the page hears "connected" only after it
    func peripheral(_ p: CBPeripheral, didUpdateNotificationStateFor c: CBCharacteristic, error: Error?) {
        guard c.uuid == HeartRate.hrMeasure else { return }
        if error != nil { if answer != nil { fail("connect") }; return }
        connectTimer?.invalidate(); connectTimer = nil
        status(true)
        let name = p.name ?? ""
        finish(["name": name.isEmpty ? "HR sensor" : name, "id": p.identifier.uuidString], nil)
    }

    func peripheral(_ p: CBPeripheral, didUpdateValueFor c: CBCharacteristic, error: Error?) {
        guard wanted, error == nil, let v = c.value else { return }
        if c.uuid == HeartRate.batLevel { if let b = v.first { battery = Int(b) }; return }
        guard c.uuid == HeartRate.hrMeasure, let j = HrParse.json([UInt8](v), battery: battery) else { return }
        js("window.__tnhr&&__tnhr(\(j))")
    }

    private func status(_ on: Bool) { js("window.__tnhrs&&__tnhrs({\"connected\":\(on)})") }
}

/// what the scan found, for the list on screen
final class HrPickList: ObservableObject {
    struct Row: Identifiable { let id: UUID; let sensor: CBPeripheral; var name: String; var bars: Int }
    @Published var rows: [Row] = []
    var onPick: ((CBPeripheral) -> Void)?
    var onCancel: (() -> Void)?

    func add(_ p: CBPeripheral, rssi: Int, name: String? = nil) {
        let n = name ?? p.name ?? "", b = HrParse.bars(rssi)
        if let i = rows.firstIndex(where: { $0.id == p.identifier }) {
            if !n.isEmpty && rows[i].name != n { rows[i].name = n }
            if rows[i].bars != b { rows[i].bars = b }
        } else {
            rows.append(Row(id: p.identifier, sensor: p, name: n, bars: b))
        }
    }
}

struct HrPickView: View {
    @ObservedObject var list: HrPickList

    var body: some View {
        VStack(spacing: 14) {
            Text("בחירת שעון או צמיד").font(.title2.bold())
            Text("הפעילו בשעון שידור דופק (HR broadcast) והחזיקו אותו קרוב.")
                .font(.subheadline).foregroundColor(.secondary).multilineTextAlignment(.center)
            if list.rows.isEmpty {
                Spacer()
                ProgressView()
                Text("מחפש...").foregroundColor(.secondary)
                Spacer()
            } else {
                ScrollView {
                    VStack(spacing: 8) {
                        ForEach(list.rows) { r in
                            Button { list.onPick?(r.sensor) } label: {
                                HStack {
                                    Image(systemName: "heart.fill").foregroundColor(.red)
                                    Text(r.name.isEmpty ? "חיישן דופק" : r.name)
                                    Spacer()
                                    Text(String(repeating: "●", count: r.bars) + String(repeating: "○", count: 3 - r.bars))
                                        .foregroundColor(.secondary)
                                }
                                .padding(12)
                                .frame(minHeight: 48)
                                .background(Color.gray.opacity(0.18))
                                .cornerRadius(12)
                                .contentShape(Rectangle())
                            }
                            .buttonStyle(.plain)
                        }
                    }
                }
            }
            Button("ביטול") { list.onCancel?() }.keyboardShortcut(.cancelAction).padding(.vertical, 6)
        }
        .padding(20)
        .frame(minWidth: 300, maxWidth: .infinity, minHeight: 320, maxHeight: .infinity)
        .environment(\.layoutDirection, .rightToLeft)
    }
}
