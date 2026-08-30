import { Button, Dialog, Input, Text, useKumoToastManager } from "@cloudflare/kumo";
import { type FormEvent, useEffect, useState } from "react";
import {
	useDeactivateInboxAddress,
	useUpdateInboxAddress,
} from "~/queries/inbox";
import type { InboxAddress } from "~/types";

function AddressSettings({ address }: { address: InboxAddress }) {
	const toastManager = useKumoToastManager();
	const updateAddress = useUpdateInboxAddress();
	const deactivateAddress = useDeactivateInboxAddress();
	const [displayName, setDisplayName] = useState(address.displayName);
	const [signature, setSignature] = useState(address.signature);

	useEffect(() => {
		setDisplayName(address.displayName);
		setSignature(address.signature);
	}, [address.displayName, address.signature]);

	const save = async (event: FormEvent) => {
		event.preventDefault();
		try {
			await updateAddress.mutateAsync({
				email: address.email,
				displayName,
				signature,
			});
			toastManager.add({ title: "Address settings saved" });
		} catch (error) {
			toastManager.add({
				title: error instanceof Error ? error.message : "Could not save address settings",
				variant: "error",
			});
		}
	};

	const activateOrMakePrimary = async () => {
		try {
			await updateAddress.mutateAsync({
				email: address.email,
				displayName,
				signature,
				makePrimary: address.active ? true : undefined,
			});
			toastManager.add({ title: address.active ? "Primary address updated" : "Address activated" });
		} catch (error) {
			toastManager.add({
					title: error instanceof Error ? error.message : "Could not update address",
				variant: "error",
			});
		}
	};

	const deactivate = async () => {
		try {
			await deactivateAddress.mutateAsync(address.email);
			toastManager.add({ title: "Address deactivated" });
		} catch (error) {
			toastManager.add({
				title: error instanceof Error ? error.message : "Could not deactivate address",
				variant: "error",
			});
		}
	};

	return (
		<form onSubmit={save} className="space-y-4 rounded-xl border border-kumo-line p-4">
			<div className="flex flex-wrap items-center justify-between gap-2">
				<div>
					<div className="text-sm font-semibold text-kumo-default">{address.email}</div>
					<div className="mt-0.5 text-xs text-kumo-subtle">
						{address.primary ? "Primary address" : address.active ? "Active address" : "Inactive address"}
					</div>
				</div>
				{!address.primary && (
					<div className="flex gap-2">
						{address.active ? (
							<Button type="button" variant="secondary" size="xs" onClick={deactivate} loading={deactivateAddress.isPending}>
								Deactivate
							</Button>
						) : null}
						<Button type="button" variant="secondary" size="xs" onClick={activateOrMakePrimary} loading={updateAddress.isPending}>
							{address.active ? "Make primary" : "Activate"}
						</Button>
					</div>
				)}
			</div>
			<Input
				label="Display name"
				value={displayName}
				onChange={(event) => setDisplayName(event.target.value)}
				placeholder="Your name"
				disabled={!address.active}
			/>
			<label className="grid gap-1.5 text-sm font-medium text-kumo-default">
				Signature
				<textarea
					value={signature}
					onChange={(event) => setSignature(event.target.value)}
					rows={4}
					maxLength={10_000}
					disabled={!address.active}
					className="resize-y rounded-lg border border-kumo-line bg-kumo-base px-3 py-2 text-sm text-kumo-default focus:outline-none focus:ring-1 focus:ring-kumo-ring"
					placeholder="Added automatically to new messages and replies"
				/>
			</label>
			{address.active && <div className="flex justify-end">
				<Button type="submit" variant="primary" size="sm" loading={updateAddress.isPending}>
					Save
				</Button>
			</div>}
		</form>
	);
}

export function InboxSettingsDialog({
	open,
	onOpenChange,
	addresses,
}: {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	addresses: InboxAddress[];
}) {
	return (
		<Dialog.Root open={open} onOpenChange={onOpenChange}>
			<Dialog size="lg" className="max-h-[90svh] overflow-y-auto p-6">
				<Dialog.Title className="text-lg font-semibold">Inbox settings</Dialog.Title>
				<Dialog.Description className="mt-1 text-sm text-kumo-subtle">
					Choose the sender name, signature and primary address used by the composer.
				</Dialog.Description>
				<div className="mt-6 space-y-4">
					{addresses.length === 0 ? (
						<Text size="sm">No configured addresses were found.</Text>
					) : addresses.map((address) => (
						<AddressSettings key={address.email} address={address} />
					))}
				</div>
				<div className="mt-6 flex justify-end">
					<Dialog.Close render={(props) => <Button {...props} variant="secondary">Close</Button>} />
				</div>
			</Dialog>
		</Dialog.Root>
	);
}
