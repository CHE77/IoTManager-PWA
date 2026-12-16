#!/usr/bin/env python3
"""Verify possession of an enrolled device key over MQTT; no settings writes."""
import argparse
import getpass
import hashlib
import hmac
import secrets
import ssl
import sys
import time

REQUEST = b'IoTM RPC v1 proof request'
RESPONSE = b'IoTM RPC v1 proof response readonly'


def tag(key, device, nonce, response=False):
    identity = device.encode('ascii')
    if len(key) != 32 or len(nonce) != 32 or not 1 <= len(identity) <= 48:
        raise ValueError('Invalid proof fields')
    label = RESPONSE if response else REQUEST
    return hmac.new(key, label + b'\0' + bytes([len(identity)]) + identity + nonce,
                    hashlib.sha256).digest()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('device')
    parser.add_argument('--root', required=True)
    parser.add_argument('--host', default='127.0.0.1')
    parser.add_argument('--port', type=int)
    parser.add_argument('--websocket', action='store_true',
                        help='Use MQTT over WebSocket at /mqtt')
    parser.add_argument('--username', required=True)
    parser.add_argument('--ca', help='CA PEM for verified TLS')
    parser.add_argument('--lab-plaintext', action='store_true',
                        help='Explicit isolated lab only, broker on loopback')
    args = parser.parse_args()
    try:
        import rpc_keyring
        from rpc_enroll import read_key
        import paho.mqtt.client as mqtt
        rpc_keyring.filename(args.device)
        if (not args.root or len(args.root.encode('utf-8')) > 96 or
                args.root.split('/')[-1] != args.device or
                any(c in args.root for c in ('+', '#', '\0'))):
            raise ValueError('Invalid device topic')
        if args.lab_plaintext:
            if args.ca or args.host != '127.0.0.1':
                raise ValueError('Plaintext lab requires loopback broker and no CA argument')
        elif not args.ca:
            raise ValueError('Verified TLS requires --ca')
        if args.websocket and not args.lab_plaintext and args.port is None:
            raise ValueError('Specify the verified TLS WebSocket port')
        port = args.port or (9002 if args.websocket else (18884 if args.lab_plaintext else 8883))
        if not 1 <= port <= 65535:
            raise ValueError('Invalid port')
        key = read_key(args.device)
        nonce = secrets.token_bytes(32)
        request = nonce + tag(key, args.device, nonce)
        expected = nonce + tag(key, args.device, nonce, True)
        del key
        request_topic = args.root + '/rpc/v1/proof/request'
        response_topic = args.root + '/rpc/v1/proof/response'
        state = {'sent': False, 'verified': False, 'error': False}
        client = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2, protocol=mqtt.MQTTv311,
                             clean_session=True,
                             transport='websockets' if args.websocket else 'tcp')
        if args.websocket:
            client.ws_set_options(path='/mqtt')
        client.username_pw_set(args.username, getpass.getpass('MQTT password: '))
        if not args.lab_plaintext:
            client.tls_set_context(ssl.create_default_context(cafile=args.ca))

        def on_connect(c, userdata, flags, reason, properties):
            if reason.is_failure:
                state['error'] = True
                return
            if c.subscribe(response_topic, qos=0)[0] != mqtt.MQTT_ERR_SUCCESS:
                state['error'] = True

        def on_subscribe(c, userdata, mid, reasons, properties):
            if state['sent'] or not reasons or any(r.is_failure for r in reasons):
                state['error'] = True
                return
            state['sent'] = True
            if c.publish(request_topic, request, qos=0, retain=False).rc != mqtt.MQTT_ERR_SUCCESS:
                state['error'] = True

        def on_message(c, userdata, message):
            if (state['sent'] and message.topic == response_topic and not message.retain and
                    hmac.compare_digest(message.payload, expected)):
                state['verified'] = True

        client.on_connect = on_connect
        client.on_subscribe = on_subscribe
        client.on_message = on_message
        client.connect(args.host, port, keepalive=15)
        try:
            deadline = time.monotonic() + 10
            while time.monotonic() < deadline and not state['verified'] and not state['error']:
                if client.loop(timeout=0.2) != mqtt.MQTT_ERR_SUCCESS:
                    state['error'] = True
        finally:
            client.disconnect()
        if state['verified']:
            print('KEY_PROOF_VERIFIED (read-only; remote writes disabled)')
            return 0
        print('Proof not verified. Check broker ACL, device firmware and local key.', file=sys.stderr)
        return 1
    except (OSError, ValueError, ImportError) as exc:
        print('Proof setup failed: ' + type(exc).__name__, file=sys.stderr)
        return 1
    except KeyboardInterrupt:
        return 130


if __name__ == '__main__':
    sys.exit(main())
