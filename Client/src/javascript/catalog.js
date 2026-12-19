import { db } from "./firebase.js";
import {
    collection,
    onSnapshot,
    query,
    where
} from "https://www.gstatic.com/firebasejs/12.6.0/firebase-firestore.js";

export function subscribeToPublishedProducts(onProducts, onError) {
    const productsRef = query(
        collection(db, "products"),
        where("status", "==", "published")
    );

    return onSnapshot(productsRef, snapshot => {
        const products = [];
        let invalidCount = 0;

        snapshot.docs.forEach(document => {
            const data = document.data();
            const price = data.price;
            if (
                typeof data.name !== "string"
                || !data.name.trim()
                || typeof price !== "number"
                || !Number.isSafeInteger(price)
                || price < 0
            ) {
                invalidCount += 1;
                console.error(`Published product ${document.id} has an invalid name or price.`);
                return;
            }

            products.push({
                id: document.id,
                name: data.name.trim(),
                description: typeof data.description === "string" ? data.description : "",
                category: typeof data.category === "string" ? data.category : "Khác",
                imageUrl: typeof data.imageUrl === "string" ? data.imageUrl : "",
                price,
                status: data.status,
                createdAt: data.createdAt?.toMillis?.() || 0
            });
        });

        products.sort((first, second) => second.createdAt - first.createdAt);
        onProducts({ products, invalidCount });
    }, onError);
}
