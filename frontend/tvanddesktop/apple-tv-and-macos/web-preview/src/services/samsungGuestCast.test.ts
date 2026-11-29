import assert from "node:assert/strict";
import { test } from "node:test";
import { guestRadioEndpoint } from "./samsungGuestCast";

const offer = { id: "11111111-1111-4111-8111-111111111111", address: "192.168.1.30", port: 49000 };

test("Samsung receives the temporary endpoint on the receiver's own network", () => {
  assert.equal(guestRadioEndpoint(offer, "192.168.1.20", "255.255.255.0"),
    "http://192.168.1.30:49000/megaradio/guest/11111111-1111-4111-8111-111111111111");
  assert.ok(guestRadioEndpoint(offer, "192.168.2.20", "255.255.252.0"));
});

test("Samsung rejects arbitrary hosts, ports, paths and invalid local network details", () => {
  for (const address of ["127.0.0.1", "8.8.8.8", "192.168.2.30", "192.168.1.0",
    "192.168.1.255", "192.168.1.20", "192.168.1.030", "192.168.1.30@localhost", "192.168.1.30/"]) {
    assert.equal(guestRadioEndpoint({ ...offer, address }, "192.168.1.20", "255.255.255.0"), null, address);
  }
  assert.equal(guestRadioEndpoint({ ...offer, port: 8001 }, "192.168.1.20", "255.255.255.0"), null);
  assert.equal(guestRadioEndpoint({ ...offer, id: "11111111-1111-4111-8111-111111111111/a" }, "192.168.1.20", "255.255.255.0"), null);
  assert.equal(guestRadioEndpoint(offer, "192.168.1.20", "255.255.0.255"), null);
});
